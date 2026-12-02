//#region src/mosaic.ts
var e = (e, t, n) => e[(t & 1) << 1 | n & 1];
function t(e) {
	let t = (t, n) => {
		let r = e >>> ((t << 1 & 14 | n & 1) << 1) & 3;
		return r === 3 ? 1 : r;
	}, n = [
		t(0, 0),
		t(0, 1),
		t(1, 0),
		t(1, 1)
	], r = n.filter((e) => e === 0).length, i = n.filter((e) => e === 1).length, a = n.filter((e) => e === 2).length, o = n[0] === 1 && n[3] === 1 || n[1] === 1 && n[2] === 1;
	return e !== 0 && (e >>> 0 & 255) * 16843009 == e >>> 0 && r === 1 && i === 2 && a === 1 && o ? n : null;
}
function n(t, n) {
	let { width: r, height: i, colors: a, data: o } = t;
	if (a < 3 || o.length < r * i * a) return !1;
	for (let t = 0; t < i; t++) for (let i = 0; i < r; i++) {
		let s = e(n, t, i), c = (t * r + i) * a;
		for (let e = 0; e < 3; e++) if (e !== s && o[c + e] !== 0) return !1;
	}
	return !0;
}
//#endregion
//#region src/camera.ts
var r = (e) => typeof e == "object" && e ? e : {}, i = (e) => typeof e == "number" && Number.isFinite(e) ? e : 0, a = (e) => typeof e == "string" ? e.trim() : "", o = (e) => Array.isArray(e) ? e.map(i) : [];
function s(e, t) {
	let n = Array.isArray(e) ? e.map(o) : [];
	if (n.length < 3 || n.some((e) => e.length < 3)) return null;
	let r = n.slice(0, 3).flatMap((e) => e.slice(0, 3));
	return r[0] > t && r.some((e) => e !== 0) ? r : null;
}
function c(e) {
	let t = r(e.metadata_common), n = r(e.fuji), a = i(t.ExposureCalibrationShift) || i(n.ExpoMidPointShift);
	if (a) return a;
	let o = i(n.DevelopmentDynamicRange), s = o === 200 || o === 400 ? o : i(n.AutoDynamicRange);
	return s === 200 || s === 400 ? -Math.log2(s / 100) : 0;
}
function l(e) {
	let n = r(e);
	if (i(n.is_foveon) > 0 || n.colors !== void 0 && i(n.colors) !== 3 || n.cdesc !== void 0 && a(n.cdesc) !== "RGBG" || n.pixel_aspect !== void 0 && i(n.pixel_aspect) !== 1) return null;
	let l = t(i(n.filters));
	if (!l) return null;
	let u = r(n.color_data), d = o(u.cam_mul), f = o(u.pre_mul), p = d[0] > 0 && d[1] > 0 && d[2] > 0 ? d : f;
	if (!(p[0] > 0 && p[1] > 0 && p[2] > 0)) return null;
	let m = s(u.cmatrix, .125) ?? s(u.rgb_cam, 0), h = i(u.maximum) - i(u.black);
	return !m || h <= 0 ? null : {
		make: a(n.camera_make),
		model: a(n.camera_model),
		cfa: l,
		mul: [
			p[0],
			p[1],
			p[2]
		],
		rgbCam: m,
		unitsPerLevel: 65535 / h,
		exposureBias: c(n)
	};
}
function u(e) {
	return [
		e[0] / e[1],
		1,
		e[2] / e[1]
	];
}
//#endregion
//#region src/errors.ts
function d(e) {
	return Object.assign(Error(e), { transient: !0 });
}
function f(e) {
	return typeof e == "object" && !!e && "transient" in e && e.transient === !0;
}
var p = /out of memory|\bOOM\b|bad_alloc|allocation failed|enlarge memory|Invalid (typed )?array length|Array buffer allocation/i;
function m(e) {
	if (e instanceof RangeError || e instanceof DOMException && (e.name === "NotReadableError" || e.name === "NotFoundError")) return !0;
	let t = e instanceof Error ? e.message : typeof e == "string" ? e : "";
	return p.test(t);
}
function h(e, t) {
	if (f(e)) return e instanceof Error ? e : d(String(e));
	if (e instanceof DOMException && e.name === "AbortError") return e;
	let n = e instanceof Error ? e.message : String(e);
	return m(e) ? d(`${t}: ${n}`) : e instanceof Error ? e : /* @__PURE__ */ Error(`${t}: ${n}`);
}
//#endregion
//#region src/libraw.ts
function g(e) {
	return {
		outputBps: 16,
		outputColor: 0,
		useCameraWb: !1,
		userMul: [
			1,
			1,
			1,
			1
		],
		highlight: 0,
		noAutoBright: !0,
		noInterpolation: !0,
		userFlip: 0,
		halfSize: e
	};
}
var _ = () => new DOMException("The LibRaw session was ended.", "AbortError"), v = (e) => typeof e == "number" && Number.isFinite(e) ? e : 0;
function ee(e) {
	if (typeof e != "object" || !e) return null;
	let t = e, n = t.data;
	if (!(n instanceof Uint16Array) || !(n.buffer instanceof ArrayBuffer)) return null;
	let r = v(t.width), i = v(t.height), a = v(t.colors) || 3;
	return r < 2 || i < 2 || n.length < r * i * a ? null : {
		width: r,
		height: i,
		colors: a,
		data: new Uint16Array(n.buffer, n.byteOffset, n.length)
	};
}
var te = class {
	worker;
	chain = Promise.resolve();
	next = 0;
	failPending = null;
	ended = !1;
	constructor(e) {
		this.worker = new Worker(e, { type: "module" });
	}
	call(e, t, n = []) {
		let r = () => new Promise((r, i) => {
			if (this.ended) {
				i(_());
				return;
			}
			let a = ++this.next;
			this.failPending = i;
			let o = (e) => {
				this.failPending = null, e();
			};
			this.worker.onmessage = ({ data: e }) => o(() => {
				e?.error ? i(m(e.error) ? d(`LibRaw: ${e.error}`) : /* @__PURE__ */ Error(`LibRaw: ${e.error}`)) : r(e?.out);
			}), this.worker.onerror = (e) => o(() => i(d(e.message || "the LibRaw worker failed"))), this.worker.postMessage({
				id: a,
				fn: e,
				args: t
			}, n);
		}), i = this.chain.then(r, r);
		return this.chain = i.catch(() => void 0), i;
	}
	async open(e, t) {
		await this.call("open", [e, t], [e.buffer]);
	}
	metadata() {
		return this.call("metadata", [!0]);
	}
	async image() {
		return ee(await this.call("imageData", []));
	}
	dispose() {
		this.ended || (this.ended = !0, this.worker.terminate(), this.failPending?.(_()), this.failPending = null);
	}
}, y = /* @__PURE__ */ ".nef,.cr2,.cr3,.arw,.dng,.orf,.raf,.pef,.srw,.rw2,.iiq,.3fr,.nrw,.kdc,.mos,.mrw,.erf,.sr2,.srf,.dcr,.rwl,.fff,.gpr,.mef,.crw,.raw,.mdc".split(","), ne = y.map((e) => e.slice(1)), b = "libraw", x = "placedDecoder";
function re(e, t) {
	let n = { ...e }, r = !1;
	for (let i of ne) {
		let a = e[i] ?? [];
		if (a.includes(t) || a[0] === b) continue;
		if (r = !0, a.length === 0) {
			n[i] = [t, b];
			continue;
		}
		let o = a.indexOf(b), s = o === -1 ? a.length : o;
		n[i] = [
			...a.slice(0, s),
			t,
			...a.slice(s)
		];
	}
	return r ? n : null;
}
function S(e, t) {
	if (e.settings.get(x, !1)) return;
	let n = re(e.stores.useSettings.getState().decoderOrder ?? {}, t);
	n && e.appSettings.update({ decoderOrder: n }), e.settings.set(x, !0);
}
//#endregion
//#region src/raf.ts
var ie = "FUJIFILMCCD-RAW", ae = 28, oe = /^(?:FINEPIX\s+)?(?:X-PRO\d|X-E\d|X-T(?!100\b|200\b)\d+|X-H\d+S?|X-S\d+|X100(?:S|T|F|V|VI)|X70|XQ[12]|X-M[15]|X[23]0)\b/i, se = /^FINEPIX(?!\s*X100\b)/i, C = (e) => String.fromCharCode(...e);
function ce(e) {
	if (e.length < 60 || C(e.subarray(0, 15)) !== ie) return null;
	let t = e.subarray(ae, 60), n = t.indexOf(0);
	return C(n === -1 ? t : t.subarray(0, n)).trim();
}
var le = (e) => oe.test(e.trim()) || se.test(e.trim());
async function w(e) {
	let t = ce(new Uint8Array(await e.slice(0, 60).arrayBuffer()));
	return t !== null && le(t);
}
//#endregion
//#region src/decoder.ts
var T = "demosaic";
function E() {
	return new DOMException("The decode was no longer needed.", "AbortError");
}
function D(e) {
	if (e.aborted) throw E();
}
var O = (e) => typeof e == "number" && Number.isFinite(e) ? e : 0, k = (e) => typeof e == "object" && e ? e : {};
function ue(e, t) {
	let n = k(e), r = O(n.width), i = O(n.height);
	return r > i == t.width > t.height ? {
		width: r,
		height: i
	} : {
		width: i,
		height: r
	};
}
async function de(e, t, n) {
	D(t);
	let r;
	try {
		r = e.libraw();
	} catch (e) {
		throw d(`LibRaw didn't start: ${e instanceof Error ? e.message : String(e)}`);
	}
	let i = () => r.dispose();
	t.addEventListener("abort", i, { once: !0 });
	try {
		return await n(r);
	} catch (e) {
		throw t.aborted ? E() : e;
	} finally {
		t.removeEventListener("abort", i), r.dispose();
	}
}
async function fe(e, t, r) {
	let i = new Uint8Array(await t.arrayBuffer());
	D(r.signal);
	let a = r.fullSize ? void 0 : r.targetEdge;
	await e.open(a === void 0 ? i : i.slice(), g(!1));
	let o = await e.metadata(), s = l(o);
	if (!s) return null;
	let c = O(k(o).width), u = O(k(o).height);
	if (c * u > 64e6 || c < 2 || u < 2) return null;
	let d = a !== void 0 && a <= Math.floor(Math.max(c, u) / 2);
	d && await e.open(i, g(!0)), D(r.signal);
	let f = await e.image();
	return !f || !d && !n(f, s.cfa) ? null : {
		camera: s,
		image: f,
		binned: d,
		frame: ue(o, f)
	};
}
function pe(e, t, n) {
	async function r(t, r) {
		let i = await de(n, r.signal, (e) => fe(e, t, r));
		if (!i) return null;
		D(r.signal);
		let { camera: a, image: o, binned: s, frame: c } = i, l = r.asShotMultipliers ? [...r.asShotMultipliers] : a.mul, d = await n.run({
			image: o,
			binned: s,
			cfa: a.cfa,
			unitsPerLevel: a.unitsPerLevel,
			options: e,
			mul: l,
			rgbCam: a.rgbCam,
			gain: 2 ** -a.exposureBias
		}, r.signal, r.background);
		return {
			kind: "linear",
			width: d.width,
			height: d.height,
			data: d.data,
			oriented: !1,
			asShotMultipliers: u(l),
			...a.exposureBias ? { rawExposureBias: a.exposureBias } : {},
			...s ? {
				sourceWidth: c.width,
				sourceHeight: c.height
			} : {}
		};
	}
	return {
		id: T,
		label: "Demosaic",
		version: t,
		extensions: y,
		async accepts(e, t) {
			return !(/\.raf$/i.test(t.name) && await w(e));
		},
		async decode(e, t) {
			try {
				return await r(e, t);
			} catch (e) {
				throw h(e, "Demosaic");
			}
		}
	};
}
//#endregion
//#region src/options.ts
var me = "demosaic", A = [
	"amaze",
	"rcd",
	"lmmse",
	"vng4",
	"amaze-vng4",
	"rcd-vng4"
], he = {
	amaze: "AMaZE",
	rcd: "RCD",
	lmmse: "LMMSE",
	vng4: "VNG4",
	"amaze-vng4": "AMaZE + VNG4",
	"rcd-vng4": "RCD + VNG4"
}, j = {
	method: "amaze",
	lmmseSteps: 2,
	autoThreshold: !0,
	contrast: 20
}, M = {
	method: "method",
	lmmseSteps: "lmmseSteps",
	autoThreshold: "autoThreshold",
	contrast: "contrast"
}, ge = [
	{
		key: M.method,
		label: "Method",
		type: "select",
		default: j.method,
		options: A.map((e) => ({
			value: e,
			label: he[e]
		})),
		hint: "How the demosaic works out each pixel's two missing colours from its neighbours. A two-method choice keeps the first on detail and VNG4 on flat areas."
	},
	{
		key: M.lmmseSteps,
		label: "LMMSE enhancement steps",
		type: "number",
		default: j.lmmseSteps,
		min: 0,
		max: 6,
		step: 1,
		hint: "LMMSE only. More steps smooth away more demosaic artifacts, and some fine detail with them."
	},
	{
		key: M.autoThreshold,
		label: "Auto threshold",
		type: "boolean",
		default: j.autoThreshold,
		hint: "Two-method choices only. Measure the contrast threshold between the two demosaic methods from the photo's flattest area."
	},
	{
		key: M.contrast,
		label: "Contrast threshold",
		type: "number",
		default: j.contrast,
		min: 0,
		max: 100,
		step: 1,
		hint: "Two-method choices with Auto threshold off. Areas below this contrast get the VNG4 demosaic; 0 uses the first method everywhere."
	}
], N = (e) => typeof e == "string" && A.includes(e), P = (e) => e === "amaze-vng4" || e === "rcd-vng4";
function F(e, t, n, r) {
	let i = e(t, n);
	return typeof i == "number" && Number.isFinite(i) ? Math.min(r, Math.max(0, Math.round(i))) : n;
}
function I(e) {
	let t = e(M.method, j.method), n = e(M.autoThreshold, j.autoThreshold);
	return {
		method: N(t) ? t : j.method,
		lmmseSteps: F(e, M.lmmseSteps, j.lmmseSteps, 6),
		autoThreshold: typeof n == "boolean" ? n : j.autoThreshold,
		contrast: F(e, M.contrast, j.contrast, 100)
	};
}
function L(e) {
	return e.method === "lmmse" ? `lmmse${e.lmmseSteps}` : P(e.method) ? e.autoThreshold ? `${e.method}-auto` : `${e.method}-c${e.contrast}` : e.method;
}
//#endregion
//#region src/band-worker.ts?worker&inline
var R = "(function(){let e=[`amaze`,`rcd`,`lmmse`,`vng4`,`amaze-vng4`,`rcd-vng4`],t={amaze:`AMaZE`,rcd:`RCD`,lmmse:`LMMSE`,vng4:`VNG4`,\"amaze-vng4\":`AMaZE + VNG4`,\"rcd-vng4\":`RCD + VNG4`},n={method:`amaze`,lmmseSteps:2,autoThreshold:!0,contrast:20},r={method:`method`,lmmseSteps:`lmmseSteps`,autoThreshold:`autoThreshold`,contrast:`contrast`};r.method,n.method,e.map(e=>({value:e,label:t[e]})),r.lmmseSteps,n.lmmseSteps,r.autoThreshold,n.autoThreshold,r.contrast,n.contrast;let i=Math.fround,a=-159,o=-318,s=-477,c=i(1e-5),l=i(1e-10),u=.75,d=i(.14659727707323927),f=i(.103592713382435),p=i(.0732036125103057),m=i(.0365543548389495),h=i(.5*i(.07384411893421103)),g=i(.5*i(.06207511968171489)),_=i(.5*i(.0521818194747806)),v=i(.5*i(.03687419286733595)),y=i(.5*i(.03099732204057846)),b=i(.5*i(.018413194161458882)),x=i(.13719494435797422),S=i(.05640252782101291),C=i(.169917),w=i(.108947),T=i(.069855),E=i(.0287182),D=i(1.325),O=i(.175),k=i(.075),A=820224,j=/* @__PURE__ */ new Float32Array(1),M=new Int32Array(j.buffer);function N(e,t){return j[0]=e,M[0]&2147483647&&(M[0]+=t*8388608),j[0]}let P=34028234663852886e22,F=2**-126,I=2**-125,ee=2**-124,te=2**127;function L(e){let t=Math.abs(e);return t>=I&&t<=P?e*.5:N(e,-1)}function ne(e){let t=Math.abs(e);return t>=ee&&t<=P?e*.25:N(e,-2)}function R(e){let t=Math.abs(e);return t>=F&&t<te?e*2:N(e,1)}function z(e,t,n){let r=t<e?t:e,i=e<t?t:e,a=i<n?i:n;return r<a?a:r}let B=e=>i(e*e),V=(e,t,n,r)=>i(i(i(e+t)+n)+r),H=e=>0<e?e:0;function re(){let e=/* @__PURE__ */ new ArrayBuffer(1448704),t=t=>new Float32Array(e,t),n=t(102528),r=t(410112),i=t(615168),a=t(A),o=t(871552),s=t(974208);return{rgbgreen:t(0),delhvsqsum:n,dirwts0:t(205056),dirwts1:t(307584),vcd:r,hcd:t(512640),vcdalt:i,hcdalt:t(717696),cddiffsq:a,hvwt:t(922880),dgrb0:i,dgrb1:t(666368),delp:a,delm:o,rbint:o,dgrb2:s,dgintv:s,dginth:t(1076736),dgrbsq1m:t(1179264),dgrbsq1p:t(1230592),cfa:t(1281920),pmwt:n,rbm:r,rbp:t(461440),nyquist:new Uint8Array(e,1384448),nyquist2:new Uint8Array(e,A),nyqutest:t(1397376)}}let U=(e,t)=>e[(t&1)<<1]&1;function ie(e,t){let{width:n,height:r,cfa:a}=e,o=i(1/e.clipGain),s=i(.8/e.clipGain),c=re();for(let i=-16;i<r;i+=128)for(let l=-16;l<n;l+=128){c.nyquist.fill(0,240,12560);let u=Math.min(i+160,r+16)-i,d=Math.min(l+160,n+16)-l;ae(c,e,i,l,u,d),oe(c,u,d),se(c,a,u,d,s),ce(c,a,u,d,o),le(c,a,u,d),ue(c,a,u,d);let f=de(c,a,u,d);fe(c,a,u,d),f&&pe(c,a,f),me(c,a,u,d),he(c,a,u,d,o),ge(c,a,u,d),_e(c,a,u,d,o),ve(c,a,u,d),xe(c,a,t,n,i,l,u,d)}}function ae(e,t,n,r,i,a){let{cfa:o,rgbgreen:s}=e,{width:c,height:l,data:u}=t,d=n+i,f=r+a,p=n<0?16:0,m=r<0?16:0,h=d>l?l-n:i,g=f>c?c-r:a;if(p>0)for(let e=0;e<16;e++){let t=32-e+n;for(let n=m;n<g;n++){let i=e*160+n;o[i]=u[t*c+n+r]/65535,s[i]=o[i]}}for(let e=p;e<h;e++){let t=e+n;for(let n=m;n<g;n++){let i=e*160+n;o[i]=u[t*c+n+r]/65535,s[i]=o[i]}}if(h<i)for(let e=0;e<16;e++){let t=l-e-2;for(let n=m;n<g;n++){let i=(h+e)*160+n;o[i]=u[t*c+r+n]/65535,s[i]=o[i]}}if(m>0)for(let e=p;e<h;e++){let t=e+n;for(let n=0;n<16;n++){let i=e*160+n;o[i]=u[t*c+32-n+r]/65535,s[i]=o[i]}}if(g<a)for(let e=p;e<h;e++)for(let t=0;t<16;t++){let r=e*160+g+t;o[r]=u[(n+e)*c+c-t-2]/65535,s[r]=o[r]}if(p>0&&m>0)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=e*160+t;o[n]=u[(32-e)*c+32-t]/65535,s[n]=o[n]}if(h<i&&g<a)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=(h+e)*160+g+t;o[n]=u[(l-e-2)*c+c-t-2]/65535,s[n]=o[n]}if(p>0&&g<a)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=e*160+g+t;o[n]=u[(32-e)*c+c-t-2]/65535,s[n]=o[n]}if(h<i&&m>0)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=(h+e)*160+t;o[n]=u[(l-e-2)*c+32-t]/65535,s[n]=o[n]}}function oe(e,t,n){let{cfa:r,dirwts0:a,dirwts1:o,delhvsqsum:s}=e;for(let e=2;e<t-2;e++)for(let t=2,l=e*160+t;t<n-2;t++,l++){let e=r[l],t=Math.abs(i(r[l+1]-r[l-1])),n=Math.abs(i(r[l+160]-r[l-160]));a[l]=i(i(c+Math.abs(i(r[l+320]-e)))+Math.abs(i(e-r[l-320])))+n,o[l]=i(i(c+Math.abs(i(r[l+2]-e)))+Math.abs(i(e-r[l-2])))+t,s[l]=B(t)+B(n)}}function se(e,t,n,r,a){let{cfa:o,dirwts0:s,dirwts1:l,vcd:d,hcd:f,vcdalt:p,hcdalt:m,dgintv:h,dginth:g}=e;for(let e=4;e<n-4;e++){let n=U(t,e)!==0;for(let t=4,_=e*160+t;t<r-4;t++,_++){let e=o[_],t=i(c+e),r=s[_-320],v=s[_+320],y=s[_],b=l[_-2],x=l[_+2],S=l[_],C=i(i(o[_-160]*i(r+y))/i(i(r*t)+i(y*i(c+o[_-320])))),w=i(i(o[_+160]*i(v+y))/i(i(v*t)+i(y*i(c+o[_+320])))),T=i(i(o[_-1]*i(b+S))/i(i(b*t)+i(S*i(c+o[_-2])))),E=i(i(o[_+1]*i(x+S))/i(i(x*t)+i(S*i(c+o[_+2])))),D=i(o[_-160]+L(i(e-o[_-320]))),O=i(o[_+160]+L(i(e-o[_+320]))),k=i(o[_-1]+L(i(e-o[_-2]))),A=i(o[_+1]+L(i(e-o[_+2]))),j=Math.abs(i(1-C))<u?i(e*C):D,M=Math.abs(i(1-w))<u?i(e*w):O,N=Math.abs(i(1-T))<u?i(e*T):k,P=Math.abs(i(1-E))<u?i(e*E):A,F=i(l[_-1]/i(l[_-1]+l[_+1])),I=i(s[_-160]/i(s[_+160]+s[_-160])),ee=i(1-I),te=i(1-F),ne=i(i(I*O)+i(ee*D)),R=i(i(F*A)+i(te*k));n?(d[_]=e-i(i(I*M)+i(ee*j)),f[_]=e-i(i(F*P)+i(te*N)),p[_]=e-ne,m[_]=e-R):(d[_]=i(i(I*M)+i(ee*j))-e,f[_]=i(i(F*P)+i(te*N))-e,p[_]=ne-e,m[_]=R-e),n=!n,(e>a||ne>a||R>a)&&(j=D,M=O,N=k,P=A,d[_]=p[_],f[_]=m[_]);let z=B(i(D-O)),V=B(i(j-M)),H=B(i(k-A)),re=B(i(N-P));h[_]=V<z?V:z,g[_]=re<H?re:H}}}function ce(e,t,n,r,a){let{cfa:o,vcd:s,hcd:l,vcdalt:u,hcdalt:d,cddiffsq:f}=e;for(let e=4;e<n-4;e++)for(let n=4,p=e*160+n,m=U(t,e);n<r-4;n++,p++){let e=l[p-2],t=l[p],n=l[p+2],r=i(i(3*i(i(B(e)+B(t))+B(n)))-B(i(i(e+t)+n))),h=d[p-2],g=d[p],_=d[p+2],v=i(i(3*i(i(B(h)+B(g))+B(_)))-B(i(i(h+g)+_))),y=s[p-320],b=s[p],x=s[p+320],S=i(i(3*i(i(B(y)+B(b))+B(x)))-B(i(i(y+b)+x))),C=u[p-320],w=u[p],T=u[p+320],E=i(i(3*i(i(B(C)+B(w))+B(T)))-B(i(i(C+w)+T)));v<r&&(l[p]=d[p]),E<S&&(s[p]=u[p]);let D=o[p];if(m){let e=i(-l[p]+D),t=i(-s[p]+D);if(l[p]>0){let t=l[p];if(i(3*t)>i(e+D))l[p]=-z(e,o[p-1],o[p+1])+D;else{let n=i(1-i(i(3*t)/i(i(c+e)+D)));l[p]=i(n*t)+i(i(1-n)*i(-z(e,o[p-1],o[p+1])+D))}}if(s[p]>0){let e=s[p];if(i(3*e)>i(t+D))s[p]=-z(t,o[p-160],o[p+160])+D;else{let n=i(1-i(i(3*e)/i(i(c+t)+D)));s[p]=i(n*e)+i(i(1-n)*i(-z(t,o[p-160],o[p+160])+D))}}e>a&&(l[p]=-z(e,o[p-1],o[p+1])+D),t>a&&(s[p]=-z(t,o[p-160],o[p+160])+D)}else{let e=i(l[p]+D),t=i(s[p]+D);if(l[p]<0){let t=l[p];if(i(3*t)<-i(e+D))l[p]=z(e,o[p-1],o[p+1])-D;else{let n=i(1+i(i(3*t)/i(i(c+e)+D)));l[p]=i(n*t)+i(i(1-n)*i(z(e,o[p-1],o[p+1])-D))}}if(s[p]<0){let e=s[p];if(i(3*e)<-i(t+D))s[p]=z(t,o[p-160],o[p+160])-D;else{let n=i(1+i(i(3*e)/i(i(c+t)+D)));s[p]=i(n*e)+i(i(1-n)*i(z(t,o[p-160],o[p+160])-D))}}e>a&&(l[p]=z(e,o[p-1],o[p+1])-D),t>a&&(s[p]=z(t,o[p-160],o[p+160])-D),f[p]=B(i(s[p]-l[p]))}m=+!m}}function le(e,t,n,r){let{vcd:a,hcd:o,dirwts0:s,dirwts1:c,dgintv:u,dginth:d,hvwt:f}=e;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),p=e*160+n;n<r-6;n+=2,p+=2){let e=a[p],t=a[p-160],n=a[p-320],r=a[p-480],m=a[p+160],h=a[p+320],g=a[p+480],_=o[p],v=o[p-1],y=o[p-2],b=o[p-3],x=o[p+1],S=o[p+2],C=o[p+3],w=V(e,t,n,r),T=V(e,m,h,g),E=V(_,v,y,b),D=V(_,x,S,C),O=V(B(i(e-w)),B(i(t-w)),B(i(n-w)),B(i(r-w))),k=V(B(i(e-T)),B(i(m-T)),B(i(h-T)),B(i(g-T))),A=V(B(i(_-E)),B(i(v-E)),B(i(y-E)),B(i(b-E))),j=V(B(i(_-D)),B(i(x-D)),B(i(S-D)),B(i(C-D))),M=i(c[p-1]/i(c[p-1]+c[p+1])),N=i(s[p-160]/i(s[p+160]+s[p-160])),P=i(1-N),F=i(1-M),I=i(i(l+i(N*k))+i(P*O)),ee=i(i(l+i(M*j))+i(F*A));O=i(i(u[p]+u[p-160])+u[p-320]),k=i(i(u[p]+u[p+160])+u[p+320]),A=i(i(d[p]+d[p-1])+d[p-2]),j=i(i(d[p]+d[p+1])+d[p+2]);let te=i(i(l+i(N*k))+i(P*O)),L=i(i(l+i(M*j))+i(F*A)),ne=i(ee/i(I+ee)),R=i(L/i(te+L));i(i(.5-ne)*i(.5-R))>0&&Math.abs(i(.5-R))<Math.abs(i(.5-ne))?f[p>>1]=ne:f[p>>1]=R}}function ue(e,t,n,r){let{cddiffsq:s,delhvsqsum:c,nyqutest:l}=e;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),u=e*160+n;n<r-6;n+=2,u+=2){let e=i(d*s[u]);e=i(e+i(f*V(s[u-161],s[u+a],s[u-a],s[u+161]))),e=i(e+i(p*V(s[u-320],s[u-2],s[u+2],s[u+320]))),e=i(e+i(m*V(s[u-322],s[u+o],s[u-o],s[u+322])));let t=i(h*c[u]);t=i(t+i(g*V(c[u-160],c[u+1],c[u-1],c[u+160]))),t=i(t+i(_*V(c[u-161],c[u+a],c[u-a],c[u+161]))),t=i(t+i(v*V(c[u-320],c[u-2],c[u+2],c[u+320])));let n=i(i(i(i(V(c[u-320-1],c[u-320+1],c[u-160-2],c[u-160+2])+c[u+160-2])+c[u+160+2])+c[u+320-1])+c[u+320+1]);t=i(t+i(y*n)),t=i(t+i(b*V(c[u-322],c[u+o],c[u-o],c[u+322]))),l[u>>1]=e-t}}function de(e,t,n,r){let{nyqutest:o,nyquist:s,nyquist2:c,cfa:u,hvwt:d}=e,f=0,p=0,m=161,h=0;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),i=e*160+n;n<r-6;n+=2,i+=2)o[i>>1]>0&&(s[i>>1]=1,f||=e,p=e,m=m>n?n:m,h=h<n?n:h);if(f===p||m===h)return null;p++,h++,m-=m&1,f=Math.max(8,f),p=Math.min(n-8,p),m=Math.max(8,m),h=Math.min(r-8,h),c.fill(0,320,12480);for(let e=f;e<p;e++)for(let n=e*160+m+U(t,e);n<e*160+h;n+=2){let e=s[n-320>>1]+s[n-161>>1]+s[n+a>>1]+s[n-2>>1]+s[n+2>>1]+s[n-a>>1]+s[n+161>>1]+s[n+320>>1];c[n>>1]=e>4?1:e<4?0:s[n>>1]}for(let e=f;e<p;e++)for(let n=e*160+m+U(t,e);n<e*160+h;n+=2){if(!c[n>>1])continue;let e=0,t=0,r=0,a=0,o=0,s=0;for(let l=-6;l<7;l+=2){let d=n+l*160-6;for(let n=-6;n<7;n+=2,d+=2)if(c[d>>1]){let n=u[d],c=u[d-1],l=u[d+1],f=u[d-160],p=u[d+160];e=i(e+n),t=i(t+i(c+l)),r=i(r+i(f+p)),a=i(a+i(B(i(n-c))+B(i(n-l)))),o=i(o+i(B(i(n-f))+B(i(n-p)))),s=i(s+1)}}t=i(e-L(t)),r=i(e-L(r)),s=L(s);let f=i(l+Math.abs(i(i(s*a)-i(t*t)))),p=i(l+Math.abs(i(i(s*o)-i(r*r))));d[n>>1]=f/i(p+f)}return{startRow:f,endRow:p,startCol:m,endCol:h}}function fe(e,t,n,r){let{hvwt:o,hcd:s,vcd:c,cfa:l,rgbgreen:u,dgrb0:d,dgrb2:f,nyquist2:p}=e;for(let e=8;e<n-8;e++)for(let n=e*160+8+U(t,e);n<e*160+r-8;n+=2){let e=n>>1,t=ne(V(o[n-161>>1],o[n+a>>1],o[n-a>>1],o[n+161>>1])),r=o[e],m=Math.abs(i(.5-r))<Math.abs(i(.5-t))?t:r;o[e]=m;let h=s[n];if(d[e]=i(m*i(c[n]-h))+h,u[n]=l[n]+d[e],p[e]){let t=u[n];f[2*e]=B(i(t-L(i(u[n-1]+u[n+1])))),f[2*e+1]=B(i(t-L(i(u[n-160]+u[n+160]))))}else f[2*e]=0,f[2*e+1]=0}}function pe(e,t,n){let{nyquist2:r,dgrb2:s,dgrb0:c,hcd:u,vcd:d,cfa:f,rgbgreen:p}=e;for(let e=n.startRow;e<n.endRow;e++)for(let m=e*160+n.startCol+U(t,e);m<e*160+n.endCol;m+=2){let e=m>>1;if(!r[e])continue;let t=2*(m-161>>1),n=2*(m+a>>1),h=2*(m-a>>1),g=2*(m+161>>1),_=2*(m-320>>1),v=2*(m-2>>1),y=2*(m+2>>1),b=2*(m+320>>1),x=2*(m-322>>1),S=2*(m+o>>1),D=2*(m-o>>1),O=2*(m+322>>1),k=i(l+i(i(i(i(C*s[2*e])+i(w*V(s[t],s[n],s[h],s[g])))+i(T*V(s[_],s[v],s[y],s[b])))+i(E*V(s[x],s[S],s[D],s[O])))),A=i(l+i(i(i(i(C*s[2*e+1])+i(w*V(s[t+1],s[n+1],s[h+1],s[g+1])))+i(T*V(s[_+1],s[v+1],s[y+1],s[b+1])))+i(E*V(s[x+1],s[S+1],s[D+1],s[O+1]))));c[e]=i(i(u[m]*A)+i(d[m]*k))/i(A+k),p[m]=f[m]+c[e]}}function me(e,t,n,r){let{cfa:o,delp:s,delm:c,dgrbsq1p:l,dgrbsq1m:u}=e;for(let e=6;e<n-6;e++)if(U(t,e)===0)for(let t=6,n=e*160+t;t<r-6;t+=2,n+=2){let e=n>>1;s[e]=Math.abs(i(o[n+a]-o[n-a])),c[e]=Math.abs(i(o[n+161]-o[n-161]));let t=o[n+1];l[e]=B(i(t-o[n+1-a]))+B(i(t-o[n+1+a])),u[e]=B(i(t-o[n+1-161]))+B(i(t-o[n+1+161]))}else for(let t=6,n=e*160+t;t<r-6;t+=2,n+=2){let e=n>>1,t=o[n];l[e]=B(i(t-o[n-a]))+B(i(t-o[n+a])),u[e]=B(i(t-o[n-161]))+B(i(t-o[n+161])),s[e]=Math.abs(i(o[n+1+a]-o[n+1-a])),c[e]=Math.abs(i(o[n+1+161]-o[n+1-161]))}}function he(e,t,n,r,s){let{cfa:d,delp:f,delm:p,dgrbsq1p:m,dgrbsq1m:h,rbm:g,rbp:_,pmwt:v}=e;for(let e=8;e<n-8;e++)for(let n=8+U(t,e),y=e*160+n,b=y>>1;n<r-8;n+=2,y+=2,b++){let e=d[y],t=i(c+e),n=i(R(d[y+161])/i(t+d[y+322])),r=i(R(d[y-161])/i(t+d[y-322])),C=i(R(d[y+a])/i(t+d[y+o])),w=i(R(d[y-a])/i(t+d[y-o])),T=Math.abs(i(1-n))<u?i(e*n):i(d[y+161]+L(i(e-d[y+322]))),E=Math.abs(i(1-r))<u?i(e*r):i(d[y-161]+L(i(e-d[y-322]))),D=Math.abs(i(1-C))<u?i(e*C):i(d[y+a]+L(i(e-d[y+o]))),O=Math.abs(i(1-w))<u?i(e*w):i(d[y-a]+L(i(e-d[y-o]))),k=i(i(i(c+p[b])+p[y+161>>1])+p[y+322>>1]),A=i(i(i(c+p[b])+p[y-161>>1])+p[y-322>>1]),j=i(i(i(c+f[b])+f[y+a>>1])+f[y+o>>1]),M=i(i(i(c+f[b])+f[y-a>>1])+f[y-o>>1]);g[b]=i(i(k*E)+i(A*T))/i(k+A),_[b]=i(i(j*O)+i(M*D))/i(j+M);let N=i(l+i(i(x*V(h[y-160>>1],h[y-1>>1],h[y+1>>1],h[y+160>>1]))+i(S*i(i(i(i(V(h[y-320-1>>1],h[y-320+1>>1],h[y-2-160>>1],h[y+2-160>>1])+h[y-2+160>>1])+h[y+2+160>>1])+h[y+320-1>>1])+h[y+320+1>>1])))),P=i(l+i(i(x*V(m[y-160>>1],m[y-1>>1],m[y+1>>1],m[y+160>>1]))+i(S*i(i(i(i(V(m[y-320-1>>1],m[y-320+1>>1],m[y-2-160>>1],m[y+2-160>>1])+m[y-2+160>>1])+m[y+2+160>>1])+m[y+320-1>>1])+m[y+320+1>>1]))));v[b]=N/i(P+N);let F=_[b];if(F<e){if(R(F)<e)_[b]=z(F,d[y-a],d[y+a]);else{let t=i(R(i(e-F))/i(i(c+F)+e));_[b]=i(t*F)+i(i(1-t)*z(F,d[y-a],d[y+a]))}}let I=g[b];if(I<e){if(R(I)<e)g[b]=z(I,d[y-161],d[y+161]);else{let t=i(R(i(e-I))/i(i(c+I)+e));g[b]=i(t*I)+i(i(1-t)*z(I,d[y-161],d[y+161]))}}F=_[b],F>s&&(_[b]=z(F,d[y-a],d[y+a])),I=g[b],I>s&&(g[b]=z(I,d[y-161],d[y+161]))}}function ge(e,t,n,r){let{pmwt:o,cfa:s,rbm:c,rbp:l,rbint:u}=e;for(let e=10;e<n-10;e++)for(let n=10+U(t,e),d=e*160+n,f=d>>1;n<r-10;n+=2,d+=2,f++){let e=ne(V(o[d-161>>1],o[d+a>>1],o[d-a>>1],o[d+161>>1]));Math.abs(i(.5-o[f]))<Math.abs(i(.5-e))&&(o[f]=e);let t=o[f];u[f]=L(i(i(s[d]+i(c[f]*i(1-t)))+i(l[f]*t)))}}function _e(e,t,n,r,a){let{hvwt:o,pmwt:s,rbint:l,cfa:d,dirwts0:f,dirwts1:p,rgbgreen:m,dgrb0:h}=e;for(let e=12;e<n-12;e++)for(let n=12+U(t,e),g=e*160+n,_=g>>1;n<r-12;n+=2,g+=2,_++){let e=o[_];if(Math.abs(i(.5-s[_]))<Math.abs(i(.5-e)))continue;let t=l[_],n=i(c+t),r=l[_-160],v=l[_+160],y=l[_-1],b=l[_+1],x=i(d[g-160]*2/i(n+r)),S=i(d[g+160]*2/i(n+v)),C=i(d[g-1]*2/i(n+y)),w=i(d[g+1]*2/i(n+b)),T=Math.abs(i(1-x))<u?i(t*x):i(d[g-160]+L(i(t-r))),E=Math.abs(i(1-S))<u?i(t*S):i(d[g+160]+L(i(t-v))),D=Math.abs(i(1-C))<u?i(t*C):i(d[g-1]+L(i(t-y))),O=Math.abs(i(1-w))<u?i(t*w):i(d[g+1]+L(i(t-b))),k=f[g-160],A=f[g+160],j=p[g-1],M=p[g+1],N=i(i(i(k*E)+i(A*T))/i(A+k)),P=i(i(i(j*O)+i(M*D))/i(j+M));if(N<t){if(i(2*N)<t)N=z(N,d[g-160],d[g+160]);else{let e=i(2*i(t-N)/i(i(c+N)+t));N=i(i(e*N)+i(i(1-e)*z(N,d[g-160],d[g+160])))}}if(P<t){if(i(2*P)<t)P=z(P,d[g-1],d[g+1]);else{let e=i(2*i(t-P)/i(i(c+P)+t));P=i(i(e*P)+i(i(1-e)*z(P,d[g-1],d[g+1])))}}P>a&&(P=z(P,d[g-1],d[g+1])),N>a&&(N=z(N,d[g-160],d[g+160])),m[g]=i(P*i(1-e))+i(N*e),h[_]=m[g]-d[g]}}function ve(e,t,n,r){let{dgrb0:o,dgrb1:l}=e,u,d;t[0]===1?t[1]===0?(d=0,u=1):(d=1,u=0):t[0]===0?(d=0,u=0):(d=1,u=1);for(let e=13-d;e<n-12;e+=2)for(let t=e*160+13-u>>1;t<e*160+r-12>>1;t++)l[t]=o[t],o[t]=0;for(let e=14;e<n-14;e++){let n=14+U(t,e),u=t[(e&1)<<1|n&1]>>1?o:l;for(let t=n,o=e*160+t;t<r-14;t+=2,o+=2){let e=u[o-161>>1],t=u[o+161>>1],n=u[o+a>>1],r=u[o-a>>1],l=u[o-483>>1],d=u[o+483>>1],f=u[o+s>>1],p=u[o-s>>1],m=i(1/i(i(i(c+Math.abs(i(e-t)))+Math.abs(i(e-l)))+Math.abs(i(t-l)))),h=i(1/i(i(i(c+Math.abs(i(n-r)))+Math.abs(i(n-f)))+Math.abs(i(r-f)))),g=i(1/i(i(i(c+Math.abs(i(r-n)))+Math.abs(i(r-d)))+Math.abs(i(n-p)))),_=i(1/i(i(i(c+Math.abs(i(t-e)))+Math.abs(i(t-p)))+Math.abs(i(e-d)))),v=i(i(i(i(D*e)-i(O*l))-i(k*u[o-161-2>>1]))-i(k*u[o-161-320>>1])),y=i(i(i(i(D*n)-i(O*f))-i(k*u[o+a+2>>1]))-i(k*u[o+a+320>>1])),b=i(i(i(i(D*r)-i(O*p))-i(k*u[o-a-2>>1]))-i(k*u[o-a-320>>1])),x=i(i(i(i(D*t)-i(O*d))-i(k*u[o+161+2>>1]))-i(k*u[o+161+320>>1]));u[o>>1]=i(i(i(i(m*v)+i(h*y))+i(g*b))+i(_*x))/V(m,h,g,_)}}}function ye(e,t){return i(1/i(i(i(i(e[t-160>>1]+2)-e[t+1>>1])-e[t-1>>1])+e[t+160>>1]))}function be(e,t,n){let r=n-160>>1,a=n+1>>1,o=n-1>>1,s=n+160>>1;return i(i(i(i(e[r]*t[r])+i(i(1-e[a])*t[a]))+i(i(1-e[o])*t[o]))+i(e[s]*t[s]))}function xe(e,t,n,r,a,o,s,c){let{rgbgreen:l,hvwt:u,dgrb0:d,dgrb1:f}=e,{red:p,green:m,blue:h}=n;for(let e=16;e<s-16;e++){let n=(e+a)*r+o+16,s=e*160+16,m=e*160+c-16-(c&1);if(U(t,e)===1){for(;s<m;s++,n++){let e=ye(u,s);p[n]=H(i(65535*i(l[s]-i(be(u,d,s)*e)))),h[n]=H(i(65535*i(l[s]-i(be(u,f,s)*e)))),s++,n++,p[n]=H(i(65535*i(l[s]-d[s>>1]))),h[n]=H(i(65535*i(l[s]-f[s>>1])))}if(c&1){let e=ye(u,s);p[n]=H(i(65535*i(l[s]-i(be(u,d,s)*e)))),h[n]=H(i(65535*i(l[s]-i(be(u,f,s)*e))))}}else{for(;s<m;s++,n++){p[n]=H(i(65535*i(l[s]-d[s>>1]))),h[n]=H(i(65535*i(l[s]-f[s>>1]))),s++,n++;let e=ye(u,s);p[n]=H(i(65535*i(l[s]-i(be(u,d,s)*e)))),h[n]=H(i(65535*i(l[s]-i(be(u,f,s)*e))))}c&1&&(p[n]=H(i(65535*i(l[s]-d[s>>1]))),h[n]=H(i(65535*i(l[s]-f[s>>1]))))}}for(let e=16;e<s-16;e++){let t=(e+a)*r+o;for(let n=16;n<c-16;n++)m[t+n]=H(i(65535*l[e*160+n]))}}let Se=(e,t,n)=>Math.fround(Math.fround(e*Math.fround(t-n))+n);function Ce(e,t,n,r,i,a=0){for(let o of[`red`,`green`,`blue`]){let s=e[o],c=t[o];for(let e=r;e<i;e++)s[e]=Se(n[e],s[e],c[e-a])}}function we(e){let t=e<2.5?3.97156-4.14554*Math.sqrt(1-.26891*e):.98711*e-.9633,n=1.57825+2.44413*t+1.4281*t*t+.422205*t*t*t,r=2.44413*t+2.85619*t*t+1.26661*t*t*t,i=-1.4281*t*t-1.26661*t*t*t,a=.422205*t*t*t,o=1-(r+i+a)/n;r/=n,i/=n,a/=n;let s=Float64Array.of(-a*r+1-a*a-i,(a+r)*(i+a*r),a*(r+a*i),r+a*i,-(i-1)*(i+a*r),-(a*r+a*a+i-1)*a,a*r+i+r*r-i*i,r*i+a*i*i-r*a*a-a*a*a-a*i+a,a*(r+a*i));for(let e=0;e<9;e++)s[e]/=(1+r-i+a)*(1+i+(r-a)*a);return{B:o,b1:r,b2:i,b3:a,M:s}}function Te(e,t,n,r,i,a,o){let{B:s,b1:c,b2:l,b3:u,M:d}=a,f=d[0],p=d[1],m=d[2],h=d[3],g=d[4],_=d[5],v=d[6],y=d[7],b=d[8];for(let r=0;r<i;r++){let a=e[t+r],d=s*a+c*a+l*a+u*a,f=s*e[t+r+n]+c*d+l*a+u*a;o[r]=d,o[i+r]=f,o[2*i+r]=s*e[t+r+2*n]+c*f+l*d+u*a}for(let a=3;a<r;a++){let r=a*i,d=t+a*n;for(let t=0;t<i;t++){let n=r+t;o[n]=s*e[d+t]+c*o[n-i]+l*o[n-2*i]+u*o[n-3*i]}}let x=(r-1)*i;for(let a=0;a<i;a++){let d=e[t+(r-1)*n+a],S=o[x+a]-d,C=o[x-i+a]-d,w=o[x-2*i+a]-d,T=d+f*S+p*C+m*w,E=d+h*S+g*C+_*w,D=d+v*S+y*C+b*w;o[x+a]=T;let O=s*o[x-i+a]+c*T+l*E+u*D;o[x-i+a]=O,o[x-2*i+a]=s*o[x-2*i+a]+c*O+l*T+u*E}for(let e=r-4;e>=0;e--){let t=e*i;for(let e=0;e<i;e++){let n=t+e;o[n]=s*o[n]+c*o[n+i]+l*o[n+2*i]+u*o[n+3*i]}}for(let a=0;a<r;a++){let r=a*i,s=t+a*n;for(let t=0;t<i;t++)e[s+t]=o[r+t]}}function Ee(e){if(!(e>=.6&&e<25))throw RangeError(`gaussianBlur takes sigma 0.6 to 25, not ${e}`)}function De(e,t,n,r,i){Ee(i);let a=we(i),o=new Float64Array(t);for(let i=n;i<r;i++)Te(e,i*t,1,t,1,a,o)}function Oe(e,t,n,r,i,a){Ee(a);let o=we(a),s=new Float64Array(n*8);for(let a=r;a<i;a+=8)Te(e,a,t,n,Math.min(8,i-a),o,s)}let W=Math.fround,ke=65535,Ae=24389/27,je=W(327.68),Me=W(.212671),Ne=W(.71516),Pe=W(.072169),Fe=null;function Ie(){if(Fe)return Fe;let e=/* @__PURE__ */ new Float32Array(65536),t=0;for(;t<=580;t++)e[t]=327.68*(Ae*t/ke);for(;t<65536;t++)e[t]=327.68*(116*Math.cbrt(t/ke)-16);return Fe=e,e}let Le=/* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(4)),Re=e=>(Le.setFloat32(0,e),Le.getInt32(0)),ze=e=>(Le.setInt32(0,e),Le.getFloat32(0));function Be(e){let t=e<W(5421010862427522e-35),n=t?W(W(0x10000000000000000)*e):e,r=Re(n)>>23&255;return t?r-190:r-126}function Ve(e,t){let n=t>>31;n=(n+t>>6)-n<<4;let r=t-(n<<2),i=ze(n+127<<23);i=W(i*i);let a=W(W(e*i)*i);return W(a*ze(r+127<<23))}let He=W(1.2599210498948732),Ue=W(1.5874010519681996),We=W(2/3);function Ge(e){let t=Be(e),n=Ve(e,-t),r=(t+6144)%3,i=r===1?He:r===2?Ue:1;i=Ve(i,Math.trunc((t+6144)/3)-2048),i=ze(Re(i)^Re(n)&1<<31),n=Math.abs(n);let a=W(-.6015644669532776);a=W(W(a*n)+W(2.8208892345428467)),a=W(W(a*n)+W(-5.532182216644287)),a=W(W(a*n)+W(5.8982625007629395)),a=W(W(a*n)+W(-3.809541702270508)),a=W(W(a*n)+W(2.224125623703003));let o=W(W(n*a)*a);return o=W(W(o-W(W(We*o)*W(W(o*a)-1)))*i),o}function Ke(e,t){if(e<0)return W(je*(Ae*e/ke));if(e>65535)return W(je*W(W(116*Ge(W(e/ke)))-16));let n=Math.trunc(e);e>65534&&(n=65534);let r=t[n];return W(r+W(W(t[n+1]-r)*W(e-n)))}function qe(e,t,n,r){let i=Ie();for(let a=0;a<r.length;a++)r[a]=Ke(W(W(W(Me*e[a])+W(Ne*t[a]))+W(Pe*n[a])),i)}function Je(e,t){let n=e*t;return{red:new Float32Array(n),green:new Float32Array(n),blue:new Float32Array(n)}}let Ye=Math.fround;function Xe(e,t,n,r,i,a,o){let s=0,c=0,l=0,u=0,d=0,f=0,p=a>0?a-1:0,m=a+2<n?a+2:n,h=o>0?o-1:0,g=o+2<t?o+2:t;for(let n=p;n<m;n++){let i=(n&1)<<1;for(let a=h;a<g;a++){let o=e[n*t+a],p=r[i|a&1];p===0?(s=Ye(s+o),u++):p===1?(c=Ye(c+o),d++):(l=Ye(l+o),f++)}}let _=a*t+o,v=r[(a&1)<<1|o&1];i.red[_]=v===0?e[_]:s/u,i.green[_]=v===1?e[_]:c/d,i.blue[_]=v===2?e[_]:l/f}function Ze(e,t,n){let{width:r,height:i,cfa:a,data:o}=e;for(let e=0;e<i;e++){for(let s=0;s<t;s++)Xe(o,r,i,a,n,e,s);for(let s=r-t;s<r;s++)Xe(o,r,i,a,n,e,s)}for(let e=0;e<t;e++)for(let s=t;s<r-t;s++)Xe(o,r,i,a,n,e,s);for(let e=i-t;e<i;e++)for(let s=t;s<r-t;s++)Xe(o,r,i,a,n,e,s)}let G=Math.fround;function Qe(e){let t=0;for(let n=0;n<8;n++)for(let r=0;r<2;r++)t|=e[(n&1)*2+r]<<2*(n*2+r);return t|=(t>>>2&572662306|t<<2&2290649224)&t<<1,t>>>0}function $e(e,t,n,r){let i=(t,n)=>e>>>((t<<1&14)+(n&1)<<1)&3,a=i(n,r),o=e=>{let o=[],s=[],c=0;for(let a=-1;a<=1;a++)for(let l=-1;l<=1;l++){let u=+(a===0)+ +(l===0);u!==2&&i(n+a,r+l)===e&&(o.push(t*a+l),s.push(1<<u),c+=1<<u)}return{own:a===e,offsets:Int32Array.from(o),weights:Float64Array.from(s),scale:G(1/c)}};return{colour:a,green1:o(1),green3:o(3)}}function et(e,t,n,r,i,a,o){let s=(r&3)*t,c=r>0&&r<n-1;for(let n=0;n<2;n++){let l=i[(r&7)*2+n];for(let i=0;i<2;i++){let u=i===0?a:o,{own:d,offsets:f,weights:p,scale:m}=i===0?l.green1:l.green3;if(d){for(let i=n;i<t;i+=2)u[s+i]=e[r*t+i];continue}let h=f.length;for(let i=n;i<t;i+=2){if(!c||i===0||i===t-1){u[s+i]=0;continue}let n=r*t+i,a=0;for(let t=0;t<h;t++)a=G(a+e[n+f[t]]*p[t]);u[s+i]=a*m}}}}let tt=(e,t,n,r,i)=>e?t[i]:G(n[i]+r[i]);function nt(e,t,n,r,i,a,o){let s=(n-1&3)*t,c=(n&3)*t,l=(n+1&3)*t;for(let u=0;u<2;u++){let{colour:d}=r[(n&7)*2+u],f=(d&1)==1,p=d===1?a:i;for(let r=2+u;r<t-2;r+=2){let u=n*t+r,d=u-2*t,m=u-t,h=u+t,g=u+2*t,_=0,v=0,y=0,b=0,x=0,S=0,C=0,w=0,T;_=G(_+G(Math.abs(G(e[d-2]-e[u]))*2)),v=G(v+Math.abs(G(e[d-1]-e[u-1]))),_=G(_+G(Math.abs(G(e[d-1]-e[u+1]))*2)),v=G(v+G(Math.abs(G(e[d]-e[u]))*2)),y=G(y+G(Math.abs(G(e[d+1]-e[u-1]))*2)),v=G(v+Math.abs(G(e[d+1]-e[u+1]))),y=G(y+G(Math.abs(G(e[d+2]-e[u]))*2)),w=G(w+Math.abs(G(e[m-2]-e[m]))),_=G(_+G(Math.abs(G(e[m-2]-e[h]))*2)),T=Math.abs(G(e[m-1]-e[m+1])),b=G(b+T),w=G(w+T),T=Math.abs(G(e[m-1]-e[h-1])),v=G(v+T),S=G(S+T),T=G(Math.abs(G(e[m-1]-e[h+1]))*2),_=G(_+T),x=G(x+T),b=G(b+Math.abs(G(e[m]-e[m+2]))),C=G(C+G(Math.abs(G(e[m]-e[h-2]))*2)),T=G(Math.abs(G(e[m]-e[h]))*2),v=G(v+T),S=G(S+T),x=G(x+G(Math.abs(G(e[m]-e[h+2]))*2)),T=G(Math.abs(G(e[m+1]-e[h-1]))*2),y=G(y+T),C=G(C+T),T=Math.abs(G(e[m+1]-e[h+1])),v=G(v+T),S=G(S+T),y=G(y+G(Math.abs(G(e[m+2]-e[h]))*2)),w=G(w+G(Math.abs(G(e[u-2]-e[u]))*2)),T=G(Math.abs(G(e[u-1]-e[u+1]))*2),b=G(b+T),w=G(w+T),S=G(S+Math.abs(G(e[u-1]-e[g-1]))),x=G(x+G(Math.abs(G(e[u-1]-e[g+1]))*2)),b=G(b+G(Math.abs(G(e[u]-e[u+2]))*2)),C=G(C+G(Math.abs(G(e[u]-e[g-2]))*2)),S=G(S+G(Math.abs(G(e[u]-e[g]))*2)),x=G(x+G(Math.abs(G(e[u]-e[g+2]))*2)),C=G(C+G(Math.abs(G(e[u+1]-e[g-1]))*2)),S=G(S+Math.abs(G(e[u+1]-e[g+1]))),w=G(w+Math.abs(G(e[h-2]-e[h]))),T=Math.abs(G(e[h-1]-e[h+1])),b=G(b+T),w=G(w+T),b=G(b+Math.abs(G(e[h]-e[h+2])));let E=G(Math.min(_,v,y,b,x,S,C,w)+G(Math.max(_,v,y,b,x,S,C,w)*.5)),D=e[u],O=0,k=0,A=0;_<=E&&(O=G(O+G(D+e[d-2])),k=G(k+tt(f,p,i,a,s+r-1)),A++),v<=E&&(O=G(O+G(D+e[d])),k=G(k+tt(f,p,i,a,s+r)),A++),y<=E&&(O=G(O+G(D+e[d+2])),k=G(k+tt(f,p,i,a,s+r+1)),A++),b<=E&&(O=G(O+G(D+e[u+2])),k=G(k+tt(f,p,i,a,c+r+1)),A++),x<=E&&(O=G(O+G(D+e[g+2])),k=G(k+tt(f,p,i,a,l+r+1)),A++),S<=E&&(O=G(O+G(D+e[g])),k=G(k+tt(f,p,i,a,l+r)),A++),C<=E&&(O=G(O+G(D+e[g-2])),k=G(k+tt(f,p,i,a,l+r-1)),A++),w<=E&&(O=G(O+G(D+e[u-2])),k=G(k+tt(f,p,i,a,c+r-1)),A++),f&&(O=G(O*.5));let j=G(D+G(G(k-O)/(2*A)));o[u]=j>0?j:0}}}function rt(e,t,n,r,i){let a=(r&1)<<1,o=n[a]===2||n[a|1]===2,s=o?i.blue:i.red,c=o?i.red:i.blue,l=i.green,u=(r-1)*t,d=r*t,f=(r+1)*t;for(let r=3;r<t-3;r++){let t=d+r;if(n[a|r&1]!==1){s[t]=e[t];let n=G(G(G(e[u+r-1]-l[u+r-1])+e[f+r-1])-l[f+r-1]),i=G(G(G(e[u+r+1]-l[u+r+1])+e[f+r+1])-l[f+r+1]),a=G(l[t]+G(G(n+i)*.25));c[t]=a>0?a:0}else{let n=G(l[t]+G(G(G(G(e[t-1]-l[t-1])+e[t+1])-l[t+1])/2));s[t]=n>0?n:0;let i=G(l[t]+G(G(G(G(e[u+r]-l[u+r])+e[f+r])-l[f+r])/2));c[t]=i>0?i:0}}}function it(e,t){let{width:n,height:r,cfa:i,data:a}=e,o=Qe(i),s=[];for(let e=0;e<8;e++)for(let t=0;t<2;t++)s.push($e(o,n,e,t));let c=new Float32Array(4*n),l=new Float32Array(4*n);for(let e=1;e<Math.min(3,r-1);e++)et(a,n,r,e,s,c,l);for(let e=2;e<r-2;e++)et(a,n,r,e+1,s,c,l),nt(a,n,e,s,c,l,t.green),e-1>2&&rt(a,n,i,e-1,t);Ze(e,3,t)}let K=Math.fround,at=2e3,ot=2e4,st=K(.0625/K(327.68));function ct(e,t){let n=K(-16+K(K(16/t)*e));return K(.5*K(1+K(n/K(Math.sqrt(K(1+K(n*n)))))))}function lt(e,t,n,r){let i=n*t+r,a=K(e[i+1]-e[i-1]),o=K(e[i+t]-e[i-t]),s=K(e[i+2]-e[i-2]),c=K(e[i+2*t]-e[i-2*t]);return K(K(Math.sqrt(K(K(K(K(a*a)+K(o*o))+K(s*s))+K(c*c))))*st)}function ut(e,t,n,r,i){let a=0;for(let o=n;o<n+i;o++)for(let n=r,s=o*t+n;n<r+i;n++,s++)a=K(a+e[s]);return K(a/(i*i))}function dt(e,t,n,r,i,a){let o=0;for(let s=n;s<n+i;s++)for(let n=r,c=s*t+n;n<r+i;n++,c++){let t=K(e[c]-a);o=K(o+K(t*t))}return K(o/K(i*i*a))}function ft(e,t){return e<at||e>ot||t<.5?1/0:t}function pt(e,t,n,r,i){let a=ut(e,t,n,r,i);return a<at||a>ot?1/0:ft(a,dt(e,t,n,r,i,a))}function mt(e,t,n,r,i,a,o){let s=r*r,c=0;for(;c+4<=a;c+=4){let a=0,l=0,u=0,d=0;for(let o=n;o<n+r;o++)for(let n=o*t+c*i,s=n+r;n<s;n++)a=K(a+e[n]),l=K(l+e[n+i]),u=K(u+e[n+2*i]),d=K(d+e[n+3*i]);a=K(a/s),l=K(l/s),u=K(u/s),d=K(d/s);let f=0,p=0,m=0,h=0;for(let o=n;o<n+r;o++)for(let n=o*t+c*i,s=n+r;n<s;n++){let t=K(e[n]-a),r=K(e[n+i]-l),o=K(e[n+2*i]-u),s=K(e[n+3*i]-d);f=K(f+K(t*t)),p=K(p+K(r*r)),m=K(m+K(o*o)),h=K(h+K(s*s))}o[c]=ft(a,K(f/K(s*a))),o[c+1]=ft(l,K(p/K(s*l))),o[c+2]=ft(u,K(m/K(s*u))),o[c+3]=ft(d,K(h/K(s*d)))}for(;c<a;c++)o[c]=pt(e,t,n,c*i,r)}function ht(e,t,n,r,i){let a=i-4,o=new Float32Array(a*a);for(let s=n+2;s<n+i-2;s++)for(let c=r+2;c<r+i-2;c++)o[(s-n-2)*a+c-r-2]=lt(e,t,s,c);let s=K(a*a/100),c=1;for(;c<100;c++){let e=K(c/100),t=0;for(let n=0;n<o.length;n++)t=K(t+ct(o[n],e));if(t<=s)break}return K((c+1)/100)}function gt(e,t,n){for(let r=0;r<2;r++){let i=80/(r+1),a=r===0?i:i/4,o=Math.max(0,Math.trunc(t/a)-3*r),s=Math.max(0,Math.trunc(n/a)-3*r),c=1/0,l=0,u=0,d=new Float64Array(o);for(let n=0;n<s;n++){mt(e,t,n*a,i,a,o,d);for(let e=0;e<o;e++){let t=d[e];t<c&&(c=t,l=n,u=e)}}if(!(c<=1||r===1))continue;let f=a*l,p=a*u;if(r===0)return ht(e,t,f,p,i);let m=Math.max(f-a,0),h=Math.max(p-a,0),g=Math.min(f+a,n-i),_=Math.min(p+a,t-i),v=1/0,y=0,b=0;for(let n=m;n<=g;n++)for(let r=h;r<=_;r++){let a=pt(e,t,n,r,i);a<v&&(v=a,y=n-m,b=r-h)}return v<=8?ht(e,t,m+y,h+b,i):0}return 0}function _t(e,t,n,r,i){return i?gt(e,t,n):r}function vt(e,t,n,r,i,a,o){for(let s=Math.max(2,a);s<Math.min(r-2,o);s++)for(let r=2,a=s*n+2;r<n-2;r++,a++)t[a]=ct(lt(e,n,s,r),i)}function yt(e,t,n){for(let n=0;n<2;n++)e.copyWithin(n*t+2,2*t+2,3*t-2);for(let r=n-2;r<n;r++)e.copyWithin(r*t+2,(n-3)*t+2,(n-2)*t-2);for(let r=0;r<n;r++){let n=r*t;e[n]=e[n+1]=e[n+2],e[n+t-2]=e[n+t-1]=e[n+t-3]}}let q=Math.fround,bt=65536,xt=65534,St=q(1e-7),[Ct,wt,Tt,Et,Dt]=(()=>{let e=[1,q(Math.exp(-1/8)),q(Math.exp(-4/8)),q(Math.exp(-9/8)),q(Math.exp(-2))],t=q(e[0]+q(2*q(q(q(e[1]+e[2])+e[3])+e[4])));return e.map(e=>q(e/t))})(),J=(e,t,n)=>e[(t&1)<<1|n&1],Ot=(e,t)=>t<e?t:e,Y=(e,t)=>e<t?t:e,kt=(e,t,n)=>Y(t,Ot(e,n)),At=(e,t,n)=>Y(Ot(e,t),Ot(n,Y(e,t))),X=(e,t)=>{let n=q(e-t);return q(n*n)},jt=/* @__PURE__ */ new Float32Array(1),Mt=new Int32Array(jt.buffer),Nt=2**-125;function Pt(e){let t=e<0?-e:e;return t>=Nt&&t<=34028234663852886e22?e*.5:e===0?e:(jt[0]=e,Mt[0]&2147483647&&(Mt[0]-=1<<23),jt[0])}function Ft(e,t,n){let r=n|0;if(n<0){if(t&1)return e[0];r=0}else if(n>xt){if(t&2)return e[65535];r=xt}let i=q(n-r),a=e[r],o=q(e[r+1]-a);return q(a+q(o*i))}let It,Lt,Rt,zt;function Bt(){if(!It){It=new Float32Array(bt);for(let e=0;e<bt;e++){let t=e/65535;It[e]=t<=.001867?t*17:1.044445*Math.exp(Math.log(t)/2.4)-.044445}}return It}function Vt(){if(!Lt){Lt=new Float32Array(bt);for(let e=0;e<bt;e++){let t=e/65535;Lt[e]=65535*(t<=.031746?t/17:Math.exp(Math.log((t+.044445)/1.044445)*2.4))}}return Lt}function Ht(){if(!Rt){Rt=new Float32Array(bt);for(let e=0;e<bt;e++)Rt[e]=q(e/65535)}return Rt}function Ut(){if(!zt){zt=new Float32Array(bt);for(let e=0;e<bt;e++)zt[e]=e}return zt}let Wt=/* @__PURE__ */ new Float64Array(2);function Gt(e,t,n,r,i,a,o,s,c,l,u){let d=e[n],f=e[r],p=e[i],m=e[a],h=e[o],g=e[s],_=e[c],v=e[l],y=e[u],b=q(q(q(q(q(q(q(q(q(d+f)+p)+m)+h)+g)+_)+v)+y)/9),x=q(q(q(q(q(q(q(q(q(St+X(d,b))+X(f,b))+X(p,b))+X(m,b))+X(h,b))+X(g,b))+X(_,b))+X(v,b))+X(y,b)),S=q(q(q(q(q(q(q(q(q(St+X(d,t[n]))+X(f,t[r]))+X(p,t[i]))+X(m,t[a]))+X(h,t[o]))+X(g,t[s]))+X(_,t[c]))+X(v,t[l]))+X(y,t[u])),C=q(x+S);Wt[0]=q(q(q(t[o]*x)+q(h*S))/C),Wt[1]=q(q(x*S)/C)}let Z=(e,t)=>(t&15)*e.cc1;function Kt(e,t){let{gam:n,cc1:r,height:i,width:a,data:o,gamTable:s,gamClip:c}=e,l=Z(e,t);n.fill(0,l,l+r);let u=t-10;if(!(u<0||u>=i))for(let e=0,t=u*a,r=l+10;e<a;e++)n[r+e]=Ft(s,c,o[t+e])}function qt(e,t){let{gam:n,dh:r,dv:i,cc1:a,rr1:o,cfa:s}=e,c=Z(e,t);if(r.fill(0,c,c+a),i.fill(0,c,c+a),t<2||t>=o-2)return;let l=Z(e,t-2),u=Z(e,t-1),d=Z(e,t+1),f=Z(e,t+2);for(let e=2+(J(s,t,2)&1);e<a-2;e+=2){let t=c+e,a=n[t],o=q(q(.0625*q(q(q(n[u+e-1]+n[u+e+1])+n[d+e-1])+n[d+e+1]))+q(.25*a)),s=q(q(-.25*q(n[t-2]+n[t+2]))+Pt(q(q(n[t-1]+a)+n[t+1]))),p=q(o+Pt(s));s=a>q(1.75*p)?At(s,n[t-1],n[t+1]):kt(s,0,1),r[t]=q(s-a),s=q(q(-.25*q(n[l+e]+n[f+e]))+Pt(q(q(n[u+e]+a)+n[d+e]))),p=q(o+Pt(s)),s=a>q(1.75*p)?At(s,n[u+e],n[d+e]):kt(s,0,1),i[t]=q(s-a)}for(let e=2+(J(s,t,3)&1);e<a-2;e+=2){let t=c+e,a=n[t],o=q(q(.25*q(n[t-2]+n[t+2]))-Pt(q(q(n[t-1]+a)+n[t+1]))),s=q(q(.25*q(n[l+e]+n[f+e]))-Pt(q(q(n[u+e]+a)+n[d+e])));r[t]=q(kt(o,-1,0)+a),i[t]=q(kt(s,-1,0)+a)}}function Jt(e,t){let{dh:n,dv:r,lh:i,lv:a,cc1:o,rr1:s}=e,c=Z(e,t);if(i.fill(0,c,c+o),a.fill(0,c,c+o),t<4||t>=s-4)return;let l=Z(e,t-4),u=Z(e,t-3),d=Z(e,t-2),f=Z(e,t-1),p=Z(e,t+1),m=Z(e,t+2),h=Z(e,t+3),g=Z(e,t+4);for(let e=4;e<o-4;e++){let t=c+e;i[t]=q(q(q(q(q(Ct*n[t])+q(wt*q(n[t-1]+n[t+1])))+q(Tt*q(n[t-2]+n[t+2])))+q(Et*q(n[t-3]+n[t+3])))+q(Dt*q(n[t-4]+n[t+4]))),a[t]=q(q(q(q(q(Ct*r[t])+q(wt*q(r[f+e]+r[p+e])))+q(Tt*q(r[d+e]+r[m+e])))+q(Et*q(r[u+e]+r[h+e])))+q(Dt*q(r[l+e]+r[g+e])))}}function Yt(e,t){let{gam:n,dh:r,dv:i,lh:a,lv:o,diff:s,rgb:c,cc1:l,rr1:u,cfa:d}=e,f=Z(e,t);if(s.fill(0),t>=4&&t<u-4){let n=Z(e,t-4),c=Z(e,t-3),u=Z(e,t-2),p=Z(e,t-1),m=Z(e,t+1),h=Z(e,t+2),g=Z(e,t+3),_=Z(e,t+4);for(let e=4+(J(d,t,4)&1);e<l-4;e+=2){let t=f+e;Gt(a,r,t-4,t-3,t-2,t-1,t,t+1,t+2,t+3,t+4);let l=Wt[0],d=Wt[1];Gt(o,i,n+e,c+e,u+e,p+e,t,m+e,h+e,g+e,_+e);let v=Wt[0],y=Wt[1];s[e]=q(q(q(l*y)+q(v*d))/q(d+y))}}let[p,m,h]=c;p.fill(0,f,f+l),m.fill(0,f,f+l),h.fill(0,f,f+l);for(let e=0;e<2;e++){let r=J(d,t,e),i=c[r];for(let t=e;t<l;t+=2){let e=n[f+t];i[f+t]=e,r!==1&&(m[f+t]=q(e+s[t]))}}}function Xt(e,t){let{rgb:n,cc1:r,rr1:i,cfa:a}=e;if(t<1||t>=i-1)return;let o=Z(e,t),s=Z(e,t-1),c=Z(e,t+1),l=1+(J(a,t,2)&1),u=J(a,t,l+1),d=n[u],f=n[2-u],p=n[1];for(let e=l;e<r-1;e+=2){let t=o+e;d[t]=q(p[t]+Pt(q(q(q(d[t-1]-p[t-1])+d[t+1])-p[t+1]))),f[t]=q(p[t]+Pt(q(q(q(f[s+e]-p[s+e])+f[c+e])-p[c+e])))}}function Zt(e,t){let{rgb:n,cc1:r,rr1:i,cfa:a}=e;if(t<1||t>=i-1)return;let o=Z(e,t),s=Z(e,t-1),c=Z(e,t+1),l=1+(J(a,t,1)&1),u=n[2-J(a,t,l)],d=n[1];for(let e=l;e<r-1;e+=2){let t=o+e,n=s+e,r=c+e;u[t]=q(d[t]+q(.25*q(q(q(q(q(q(q(u[n]-d[n])+u[t-1])-d[t-1])+u[t+1])-d[t+1])+u[r])-d[r])))}}function Qt(e,t,n){let{rgb:r,cc1:i,rr1:a,low:o,middle:s,high:c}=e,{r:l,b:u}=e.median[n],d=(t&1)*i;if(l.fill(0,d,d+i),u.fill(0,d,d+i),t<1||t>=a-1)return;let f=Z(e,t),p=Z(e,t-1),m=Z(e,t+1),h=r[1];for(let e=0;e<3;e+=2){let t=r[e],n=e===0?l:u;for(let e=0;e<i;e++){let n=q(t[p+e]-h[p+e]),r=q(t[f+e]-h[f+e]),i=q(t[m+e]-h[m+e]),a=Ot(n,r),l=Y(n,r);o[e]=Ot(a,i),s[e]=Y(a,Ot(l,i)),c[e]=Y(l,i)}for(let e=1;e<i-1;e++){let t=Y(Y(o[e-1],o[e]),o[e+1]),r=Ot(Ot(c[e-1],c[e]),c[e+1]);n[d+e]=At(t,At(s[e-1],s[e],s[e+1]),r)}}}function $t(e,t,n){let{rgb:r,cc1:i,cfa:a}=e,{r:o,b:s}=e.median[n],c=Z(e,t),l=(t&1)*i,[u,d,f]=r;for(let e=0;e<2;e++){let n=J(a,t,e);if(n===1)for(let t=e;t<i;t+=2){let e=c+t;u[e]=q(d[e]+o[l+t]),f[e]=q(d[e]+s[l+t])}else{let t=r[2-n],a=n===2?o:s;for(let n=e;n<i;n+=2){let e=c+n,r=l+n;t[e]=q(d[e]+a[r]),d[e]=q(.5*q(q(q(u[e]-o[r])+f[e])-s[r]))}}}}function en(e,t,n,r,i){let{rgb:a,width:o,height:s,data:c,cfa:l}=e,u=t-10;if(u<0||u>=s)return;let d=Z(e,t)+10,f=u*o;for(let e=0;e<2;e++){let t=J(l,u,e);for(let s=0;s<3;s++){let l=i[s];if(s===t)for(let t=e;t<o;t+=2)l[f+t]=kt(c[f+t],0,65535);else{let t=a[s];for(let i=e;i<o;i+=2)l[f+i]=Y(0,Ft(n,r,q(65535*t[d+i])))}}}}function tn(e,t,n){let{width:r,height:i,cfa:a,data:o}=e,s=0,c=0;t<=4?s=t-1:t<=6?(s=3,c=t-4):t<=8&&(s=3,c=t-6);let l=t!==0;l||(s=0),s=Math.max(0,s);let u=i+20,d=r+20,f=()=>new Float32Array(16*d),p={cfa:a,width:r,height:i,data:o,rr1:u,cc1:d,gamTable:l?Bt():Ht(),gamClip:l?3:1,gam:f(),dh:f(),dv:f(),lh:f(),lv:f(),diff:new Float32Array(d),rgb:[f(),f(),f()],median:Array.from({length:s},()=>({r:new Float32Array(2*d),b:new Float32Array(2*d)})),low:new Float32Array(d),middle:new Float32Array(d),high:new Float32Array(d)},m=l?Vt():Ut(),h=+!l,g=[n.red,n.green,n.blue],_=12+2*s;for(let e=0;e<u+_;e++){e<u&&Kt(p,e),e-2>=0&&e-2<u&&qt(p,e-2),e-6>=0&&e-6<u&&Jt(p,e-6),e-10>=0&&e-10<u&&Yt(p,e-10),e-11>=0&&e-11<u&&Xt(p,e-11),e-12>=0&&e-12<u&&Zt(p,e-12);for(let t=0;t<s;t++){let n=e-13-2*t;n>=0&&n<u&&Qt(p,n,t);let r=n-1;r>=0&&r<u&&$t(p,r,t)}let t=e-_;t>=0&&en(p,t,m,h,g)}t>4&&nn(a,r,i,g,c)}function nn(e,t,n,r,i){let a=t,o=2*t,s=r[1],c=Math.abs;for(let l=0;l<i;l++){for(let i=2;i<n-2;i++){let n=2+(J(e,i,2)&1),l=r[J(e,i,n)];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(s[n+1]-s[n-1])),u=c(q(s[n+a]-s[n-a])),d=q(1/q(q(1+c(q(l[n-2]-l[n])))+r)),f=q(1/q(q(1+c(q(l[n+2]-l[n])))+r)),p=q(1/q(q(1+c(q(l[n-o]-l[n])))+u)),m=q(1/q(q(1+c(q(l[n+o]-l[n])))+u)),h=q(q(q(q(q(s[n-1]-l[n-1])*d)+q(q(s[n+1]-l[n+1])*f))+q(q(s[n-a]-l[n-a])*p))+q(q(s[n+a]-l[n+a])*m));s[n]=Y(0,q(q(l[n]+.5)+q(h/q(q(q(d+f)+p)+m))))}}for(let i=2;i<n-2;i++){let n=2+(J(e,i,3)&1),l=J(e,i,n+1);for(let e=0;e<2;e++){let u=r[e===0?l:2-l];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(u[n+1]-u[n-1])),l=c(q(u[n+a]-u[n-a])),d=q(1/q(q(1+c(q(s[n-2]-s[n])))+r)),f=q(1/q(q(1+c(q(s[n+2]-s[n])))+r)),p=q(1/q(q(1+c(q(s[n-o]-s[n])))+l)),m=q(1/q(q(1+c(q(s[n+o]-s[n])))+l)),h=q(q(q(q(q(s[n-1]-u[n-1])*d)+q(q(s[n+1]-u[n+1])*f))+q(q(s[n-a]-u[n-a])*p))+q(q(s[n+a]-u[n+a])*m));u[n]=Y(0,q(q(s[n]+.5)-q(h/q(q(q(d+f)+p)+m))))}}}for(let i=2;i<n-2;i++){let n=2+(J(e,i,2)&1),l=2-J(e,i,n),u=r[l],d=r[2-l];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(s[n+1]-s[n-1])),l=c(q(s[n+a]-s[n-a])),f=q(1/q(q(1+c(q(d[n-2]-d[n])))+r)),p=q(1/q(q(1+c(q(d[n+2]-d[n])))+r)),m=q(1/q(q(1+c(q(d[n-o]-d[n])))+l)),h=q(1/q(q(1+c(q(d[n+o]-d[n])))+l)),g=q(q(q(q(q(s[n-1]-u[n-1])*f)+q(q(s[n+1]-u[n+1])*p))+q(q(s[n-a]-u[n-a])*m))+q(q(s[n+a]-u[n+a])*h));u[n]=Y(0,q(q(s[n]+.5)-q(g/q(q(q(f+p)+m)+h))))}}}}let Q=Math.fround,$=Q(1e-5),rn=Q(1e-10),an=65536;function on(e,t,n){let r=Q(Q(Q(e[t-3*n]-e[t-n])-e[t+n])+e[t+3*n]),i=Q(3*Q(e[t-2*n]+e[t+2*n])),a=Q(Q(r-i)+Q(6*e[t]));return Q(a*a)}let sn=(e,t,n)=>Q(Q(e*Q(t-n))+n),cn=e=>rn<e?e:rn;function ln(e,t){let{width:n,height:r,cfa:i,data:a}=e,o=(e,t)=>i[(e&1)<<1|t&1],s=Math.ceil(r/176),c=Math.ceil(n/176),l=/* @__PURE__ */ new Float32Array(37636),u=[/* @__PURE__ */ new Float32Array(37636),/* @__PURE__ */ new Float32Array(37636),/* @__PURE__ */ new Float32Array(37636)],d=u[1],f=/* @__PURE__ */ new Float32Array(37636),p=/* @__PURE__ */ new Float32Array(18818),m=p,h=/* @__PURE__ */ new Float32Array(18818),g=/* @__PURE__ */ new Float32Array(18818),_=[/* @__PURE__ */ new Float32Array(186),/* @__PURE__ */ new Float32Array(186),/* @__PURE__ */ new Float32Array(186)],v=/* @__PURE__ */ new Float32Array(188);for(let e=0;e<s;e++)for(let i=0;i<c;i++){let y=e*176,b=Math.min(y+194,r);if(y+9===b-9)continue;let x=i*176,S=Math.min(x+194,n);if(x+9===S-9)continue;let C=Math.min(b-y,194),w=Math.min(S-x,194);for(let e=y;e<b;e++){let t=u[o(e,x)],r=u[o(e,x+1)];for(let i=x,o=(e-y)*194,s=e*n+x;i<S;i++,o++,s++){let e=Q(a[s]/an),n=e>1?1:e>0?e:0;l[o]=n,t[o]=n,r[o]=n}}for(let e=3;e<Math.min(C-3,5);e++){let t=_[e-3];for(let n=4,r=e*194+n;n<w-4;n++,r++)t[n-4]=on(l,r,194)}let T=_[0],E=_[1],D=_[2];for(let e=4;e<C-4;e++){for(let t=3,n=e*194+t;t<w-3;t++,n++)v[t-3]=on(l,n,1);for(let t=4,n=(e+1)*194+t;t<w-4;t++,n++)D[t-4]=on(l,n,194);for(let t=4,n=e*194+t;t<w-4;t++,n++){let e=cn(Q(Q(T[t-4]+E[t-4])+D[t-4])),r=cn(Q(Q(v[t-4]+v[t-3])+v[t-2]));f[n]=e/Q(e+r)}let t=T;T=E,E=D,D=t}for(let e=2;e<C-2;e++)for(let t=2+(o(e,0)&1),n=e*194+t,r=n>>1;t<w-2;t+=2,n+=2,r++){let e=Q(Q(Q(l[n-194]+l[n+194])+l[n-1])+l[n+1]),t=Q(Q(Q(l[n-194-1]+l[n-194+1])+l[n+194-1])+l[n+194+1]);m[r]=Q(Q(l[n]+Q(.5*e))+Q(.25*t))}for(let e=4;e<C-4;e++)for(let t=4+(o(e,0)&1),n=e*194+t,r=n>>1;t<w-4;t+=2,n+=2,r++){let e=l[n],t=Math.abs(Q(l[n-194]-l[n+194])),i=Math.abs(Q(l[n-1]-l[n+1])),a=Q(Q($+Q(t+Math.abs(Q(e-l[n-388]))))+Q(Math.abs(Q(l[n-194]-l[n-582]))+Math.abs(Q(l[n-388]-l[n-776])))),o=Q(Q($+Q(t+Math.abs(Q(e-l[n+388]))))+Q(Math.abs(Q(l[n+194]-l[n+582]))+Math.abs(Q(l[n+388]-l[n+776])))),s=Q(Q($+Q(i+Math.abs(Q(e-l[n-2]))))+Q(Math.abs(Q(l[n-1]-l[n-3]))+Math.abs(Q(l[n-2]-l[n-4])))),c=Q(Q($+Q(i+Math.abs(Q(e-l[n+2]))))+Q(Math.abs(Q(l[n+1]-l[n+3]))+Math.abs(Q(l[n+2]-l[n+4])))),u=m[r],p=Q(u+u),h=Q($+u),g=Q(Q(l[n-194]*p)/Q(h+m[r-194])),_=Q(Q(l[n+194]*p)/Q(h+m[r+194])),v=Q(Q(l[n-1]*p)/Q(h+m[r-1])),y=Q(Q(l[n+1]*p)/Q(h+m[r+1])),b=Q(Q(Q(o*g)+Q(a*_))/Q(a+o)),x=Q(Q(Q(s*y)+Q(c*v))/Q(c+s)),S=f[n],C=Q(.25*Q(Q(f[n-194-1]+f[n-194+1])+Q(f[n+194-1]+f[n+194+1]))),w=Math.abs(Q(.5-S))<Math.abs(Q(.5-C))?C:S;d[n]=sn(w,x,b)}for(let e=3;e<C-3;e++)for(let t=3,n=e*194+t,r=n>>1;t<w-3;t+=2,n+=2,r++)h[r]=on(l,n,195),g[r]=on(l,n,193);for(let e=4;e<C-4;e++)for(let t=4+(o(e,0)&1),n=e*194+t,r=n>>1,i=n-194-1>>1,a=n+194-1>>1;t<w-4;t+=2,n+=2,r++,i++,a++){let e=cn(Q(Q(h[i]+h[r])+h[a+1])),t=cn(Q(Q(g[i+1]+g[r])+g[a]));p[r]=e/Q(e+t)}for(let e=4;e<C-4;e++){let t=4+(o(e,0)&1),n=u[2-o(e,t)];for(let r=t,i=e*194+r,a=i>>1,o=i-194-1>>1,s=i+194-1>>1;r<w-4;r+=2,i+=2,a++,o++,s++){let e=p[a],t=Q(.25*Q(Q(Q(p[o]+p[o+1])+p[s])+p[s+1])),r=Math.abs(Q(.5-e))<Math.abs(Q(.5-t))?t:e,c=d[i],l=n[i-194-1],u=n[i-194+1],f=n[i+194-1],m=n[i+194+1],h=Math.abs(Q(l-m)),g=Math.abs(Q(u-f)),_=Q(Q(Q($+h)+Math.abs(Q(l-n[i-582-3])))+Math.abs(Q(c-d[i-388-2]))),v=Q(Q(Q($+g)+Math.abs(Q(u-n[i-582+3])))+Math.abs(Q(c-d[i-388+2]))),y=Q(Q(Q($+g)+Math.abs(Q(f-n[i+582-3])))+Math.abs(Q(c-d[i+388-2]))),b=Q(Q(Q($+h)+Math.abs(Q(m-n[i+582+3])))+Math.abs(Q(c-d[i+388+2]))),x=Q(l-d[i-194-1]),S=Q(u-d[i-194+1]),C=Q(f-d[i+194-1]),w=Q(m-d[i+194+1]),T=Q(Q(Q(_*w)+Q(b*x))/Q(_+b)),E=Q(Q(Q(v*C)+Q(y*S))/Q(v+y));n[i]=c+sn(r,E,T)}}for(let e=4;e<C-4;e++)for(let t=4+(o(e,1)&1),n=e*194+t;t<w-4;t+=2,n+=2){let e=f[n],t=Q(.25*Q(Q(f[n-194-1]+f[n-194+1])+Q(f[n+194-1]+f[n+194+1]))),r=Math.abs(Q(.5-e))<Math.abs(Q(.5-t))?t:e,i=d[n],a=Q($+Math.abs(Q(i-d[n-388]))),o=Q($+Math.abs(Q(i-d[n+388]))),s=Q($+Math.abs(Q(i-d[n-2]))),c=Q($+Math.abs(Q(i-d[n+2]))),l=d[n-194],p=d[n+194],m=d[n-1],h=d[n+1];for(let e=0;e<=2;e+=2){let t=u[e],d=t[n-194],f=t[n+194],g=t[n-1],_=t[n+1],v=Math.abs(Q(d-f)),y=Math.abs(Q(g-_)),b=Q(Q(a+v)+Math.abs(Q(d-t[n-582]))),x=Q(Q(o+v)+Math.abs(Q(f-t[n+582]))),S=Q(Q(s+y)+Math.abs(Q(g-t[n-3]))),C=Q(Q(c+y)+Math.abs(Q(_-t[n+3]))),w=Q(d-l),T=Q(f-p),E=Q(g-m),D=Q(_-h),O=Q(Q(Q(b*T)+Q(x*w))/Q(b+x)),k=Q(Q(Q(C*E)+Q(S*D))/Q(C+S));t[n]=i+sn(r,k,O)}}let O=y+9,k=b-(s-1,9),A=x+9,j=S-(c-1,9);for(let e=O;e<k;e++)for(let r=A,i=(e-y)*194+r-x,a=e*n+r;r<j;r++,i++,a++){let e=u[0][i]*an,n=d[i]*an,r=u[2][i]*an;t.red[a]=e>0?e:0,t.green[a]=n>0?n:0,t.blue[a]=r>0?r:0}}Ze(e,9,t)}function un(e,t,n){switch(t.method){case`amaze`:case`amaze-vng4`:return ie(e,n);case`rcd`:case`rcd-vng4`:return ln(e,n);case`lmmse`:return tn(e,t.lmmseSteps,n);case`vng4`:return it(e,n)}}let dn={amaze:48,rcd:48,lmmse:24,vng4:8,\"amaze-vng4\":48,\"rcd-vng4\":48},fn={amaze:128,rcd:176,lmmse:2,vng4:2,\"amaze-vng4\":128,\"rcd-vng4\":176};function pn(e,t,n,r){let i=Math.max(0,Math.floor((e.start-n)/r)*r),a=Math.min(t,e.end+n),o=(a-i)%r;return a<t&&o>0&&o<=15&&(a=Math.min(t,a+15+1-o)),{start:i,end:a}}function mn(e,t,n,r,i){return{width:t,height:i.end-i.start,cfa:n,clipGain:r,data:e.subarray(i.start*t,i.end*t)}}function hn(e,t,n,r,i,a,o,s){let c=pn(a,n,dn[o.method],fn[o.method]),l=Je(t,c.end-c.start);un(mn(e,t,r,i,c),o,l);let u=(a.start-c.start)*t,d=(a.end-c.start)*t;s.red.set(l.red.subarray(u,d),a.start*t),s.green.set(l.green.subarray(u,d),a.start*t),s.blue.set(l.blue.subarray(u,d),a.start*t)}let gn=[[1,1,1],[1.7320508,-1.7320508,0],[-1,-1,2]],_n=[[1,.8660254,-.5],[1,-.8660254,-.5],[1,0,1]];function vn(e,t,n,r=[1,1,1]){let i=Math.max(...t),a=Math.min(...t),o=65535*a/i,s=i/a/65535,c=n,l=[0,0,0],u=[0,0,0],d=[0,0,0],f=[0,0,0];for(let t=0;t<e.length;t+=4){let n=Math.min(65535,e[t]*r[0]),i=Math.min(65535,e[t+1]*r[1]),a=Math.min(65535,e[t+2]*r[2]);if(n>o||i>o||a>o){l[0]=n,l[1]=i,l[2]=a,u[0]=Math.min(n,o),u[1]=Math.min(i,o),u[2]=Math.min(a,o);let e=0,t=0;for(let n=0;n<3;n++)d[n]=gn[n][0]*l[0]+gn[n][1]*l[1]+gn[n][2]*l[2],f[n]=gn[n][0]*u[0]+gn[n][1]*u[1]+gn[n][2]*u[2],n>0&&(e+=d[n]*d[n],t+=f[n]*f[n]);let r=e>0?Math.sqrt(t/e):0;d[1]*=r,d[2]*=r,n=(_n[0][0]*d[0]+_n[0][1]*d[1]+_n[0][2]*d[2])/3,i=(_n[1][0]*d[0]+_n[1][1]*d[1]+_n[1][2]*d[2])/3,a=(_n[2][0]*d[0]+_n[2][1]*d[1]+_n[2][2]*d[2])/3}e[t]=(c[0]*n+c[1]*i+c[2]*a)*s,e[t+1]=(c[3]*n+c[4]*i+c[5]*a)*s,e[t+2]=(c[6]*n+c[7]*i+c[8]*a)*s,e[t+3]=1}}function yn(e,t,n,r,i){if(vn(e,t,n,r),i!==1)for(let t=0;t<e.length;t+=4)e[t]*=i,e[t+1]*=i,e[t+2]*=i}function bn(e,t,n){let r=new Float32Array(e.length*4);for(let i=0,a=0;i<e.length;i++,a+=4)r[a]=e[i],r[a+1]=t[i],r[a+2]=n[i];return r}let xn=(e,t,n)=>e[(t&1)<<1|n&1];function Sn(e,t){let n=0,r=1,i=0;for(let a=0;a<48;a++)i=(n+r)/2,((i/t)**+-e-1)/e-1/i>-1?r=i:n=i;let a=i*(1/e-1),o=/* @__PURE__ */ new Float32Array(65536);for(let n=0;n<65536;n++){let r=n/65536;o[n]=65536*(r<i?r/t:((r+a)/(1+a))**(1/e))}return o}let Cn=null;function wn(){return Cn??=Sn(.45,4.5),Cn}function Tn(e,t,n=new Float32Array(e.width*e.height),r=0,i=e.height){let{width:a,colors:o,data:s}=e,c=wn();for(let e=r;e<i;e++){let r=xn(t,e,0),i=xn(t,e,1);for(let t=0;t<a;t+=2){let l=e*a+t;n[l]=c[s[l*o+r]],t+1<a&&(n[l+1]=c[s[(l+1)*o+i]])}}return n}function En(e,t,n,r,i){let a=8*i,o=65535-25*i,s=[0,0,0,0],c=[0,0,0,0],l=[0,0,0,0],u=[0,0,0,0];for(let i=n;i<r;i+=8){let n=Math.min(i+8,r);for(let r=0;r<t;r+=8){let d=Math.min(r+8,t);l.fill(0),u.fill(0);let f=!0;for(let s=i;s<n&&f;s++)for(let n=r;n<d;n++){let r=e[s*t+n];if(r>o||r<a){f=!1;break}let i=(s&1)<<1|n&1;l[i]+=r,u[i]++}if(f)for(let e=0;e<4;e++)s[e]+=l[e],c[e]+=u[e]}}return{sum:s,count:c}}function Dn(e,t,n,r,i,a){let o=Math.max(...a),s=t.map(e=>a[e]/o);for(let t=r;t<i;t++){let r=s[(t&1)<<1],i=s[(t&1)<<1|1];for(let a=0,o=t*n;a<n;a+=2,o+=2)e[o]*=r,a+1<n&&(e[o+1]*=i)}}function On(e){let t=new Uint16Array(new SharedArrayBuffer(e.byteLength));return t.set(e),t}var kn=class{frame=null;get shared(){if(!this.frame)throw Error(`the worker was asked to work before it was given the image`);return this.frame}handle(e){switch(e.op){case`share`:return{op:`shared`,data:On(e.data)};case`init`:return this.frame=e.frame,{op:`done`};case`samples`:{let t=this.shared,{width:n}=t.image;return Tn(t.image,t.cfa,t.samples,e.band.start,e.band.end),{op:`sums`,sums:En(t.samples,n,e.band.start,e.band.end,t.unitsPerLevel)}}case`scale`:{let t=this.shared;return Dn(t.samples,t.cfa,t.image.width,e.band.start,e.band.end,e.mul),t.clipGain=Math.max(...e.mul)/Math.min(...e.mul),{op:`done`}}case`demosaic`:{let t=this.shared;return hn(t.samples,t.image.width,t.image.height,t.cfa,t.clipGain,e.band,t.options,t.planes),{op:`done`}}case`luminance`:{let{planes:t,image:n}=this.shared,r=e.band.start*n.width,i=e.band.end*n.width;return qe(t.red.subarray(r,i),t.green.subarray(r,i),t.blue.subarray(r,i),this.luminance.subarray(r,i)),{op:`done`}}case`threshold`:{let{width:t,height:n}=this.shared.image;return{op:`threshold`,threshold:_t(this.luminance,t,n,e.threshold,e.auto)}}case`contrast`:{let{width:t,height:n}=this.shared.image,{band:r,threshold:i}=e;return i===0?this.mask.fill(1,r.start*t,r.end*t):vt(this.luminance,this.mask,t,n,i,r.start,r.end),{op:`done`}}case`edges`:return yt(this.mask,this.shared.image.width,this.shared.image.height),{op:`done`};case`blurRows`:return De(this.mask,this.shared.image.width,e.band.start,e.band.end,2),{op:`done`};case`blurColumns`:{let{width:t,height:n}=this.shared.image;return Oe(this.mask,t,n,e.columns.start,e.columns.end,2),{op:`done`}}case`blend`:return this.blend(e.band),{op:`done`};case`finish`:return{op:`finished`,data:this.finish(e.finish)}}}get luminance(){let{luminance:e}=this.shared;if(!e)throw Error(`the worker was asked for the contrast mask of a method without one`);return e}get mask(){let{mask:e}=this.shared;if(!e)throw Error(`the worker was asked for the contrast mask of a method without one`);return e}blend(e){let t=this.shared,n=this.mask,{width:r,height:i}=t.image,a=pn(e,i,dn.vng4,fn.vng4),o=Je(r,a.end-a.start);it(mn(t.samples,r,t.cfa,t.clipGain,a),o),Ce(t.planes,o,n,e.start*r,e.end*r,a.start*r)}finish({mul:e,rgbCam:t,gains:n,gain:r}){let{red:i,green:a,blue:o}=this.shared.planes,s=bn(i,a,o);return yn(s,e,t,n,r),s}};let An=/out of memory|\\bOOM\\b|bad_alloc|allocation failed|enlarge memory|Invalid (typed )?array length|Array buffer allocation/i;function jn(e){if(e instanceof RangeError||e instanceof DOMException&&(e.name===`NotReadableError`||e.name===`NotFoundError`))return!0;let t=e instanceof Error?e.message:typeof e==`string`?e:``;return An.test(t)}let Mn=new kn;onmessage=e=>{let t;try{t=Mn.handle(e.data)}catch(e){t={op:`error`,error:e instanceof Error?e.message:String(e),transient:jn(e)}}postMessage(t,{transfer:t.op===`finished`?[t.data.buffer]:[]})}})();\n//# sourceMappingURL=band-worker-DqQrBL2e.js.map", z = typeof self < "u" && self.Blob && new Blob(["(self.URL || self.webkitURL).revokeObjectURL(self.location.href);", R], { type: "text/javascript;charset=utf-8" });
function _e(e) {
	let t;
	try {
		if (t = z && (self.URL || self.webkitURL).createObjectURL(z), !t) throw "";
		let n = new Worker(t, { name: e?.name });
		return n.addEventListener("error", () => {
			(self.URL || self.webkitURL).revokeObjectURL(t);
		}), n;
	} catch {
		return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(R), { name: e?.name });
	}
}
//#endregion
//#region src/decode-worker.ts?worker&inline
var B = "(function(){let e=/out of memory|\\bOOM\\b|bad_alloc|allocation failed|enlarge memory|Invalid (typed )?array length|Array buffer allocation/i;function t(t){if(t instanceof RangeError||t instanceof DOMException&&(t.name===`NotReadableError`||t.name===`NotFoundError`))return!0;let n=t instanceof Error?t.message:typeof t==`string`?t:``;return e.test(n)}let n=[`amaze`,`rcd`,`lmmse`,`vng4`,`amaze-vng4`,`rcd-vng4`],r={amaze:`AMaZE`,rcd:`RCD`,lmmse:`LMMSE`,vng4:`VNG4`,\"amaze-vng4\":`AMaZE + VNG4`,\"rcd-vng4\":`RCD + VNG4`},i={method:`amaze`,lmmseSteps:2,autoThreshold:!0,contrast:20},a={method:`method`,lmmseSteps:`lmmseSteps`,autoThreshold:`autoThreshold`,contrast:`contrast`};a.method,i.method,n.map(e=>({value:e,label:r[e]})),a.lmmseSteps,i.lmmseSteps,a.autoThreshold,i.autoThreshold,a.contrast,i.contrast;let o=e=>e===`amaze-vng4`||e===`rcd-vng4`,s=Math.fround,c=-159,l=-318,u=-477,d=s(1e-5),f=s(1e-10),p=.75,m=s(.14659727707323927),h=s(.103592713382435),g=s(.0732036125103057),_=s(.0365543548389495),v=s(.5*s(.07384411893421103)),y=s(.5*s(.06207511968171489)),b=s(.5*s(.0521818194747806)),x=s(.5*s(.03687419286733595)),S=s(.5*s(.03099732204057846)),C=s(.5*s(.018413194161458882)),w=s(.13719494435797422),T=s(.05640252782101291),E=s(.169917),D=s(.108947),O=s(.069855),k=s(.0287182),A=s(1.325),j=s(.175),M=s(.075),N=820224,P=/* @__PURE__ */ new Float32Array(1),F=new Int32Array(P.buffer);function I(e,t){return P[0]=e,F[0]&2147483647&&(F[0]+=t*8388608),P[0]}let ee=34028234663852886e22,te=2**-126,ne=2**-125,re=2**-124,ie=2**127;function L(e){let t=Math.abs(e);return t>=ne&&t<=ee?e*.5:I(e,-1)}function ae(e){let t=Math.abs(e);return t>=re&&t<=ee?e*.25:I(e,-2)}function R(e){let t=Math.abs(e);return t>=te&&t<ie?e*2:I(e,1)}function z(e,t,n){let r=t<e?t:e,i=e<t?t:e,a=i<n?i:n;return r<a?a:r}let B=e=>s(e*e),V=(e,t,n,r)=>s(s(s(e+t)+n)+r),H=e=>0<e?e:0;function oe(){let e=/* @__PURE__ */ new ArrayBuffer(1448704),t=t=>new Float32Array(e,t),n=t(102528),r=t(410112),i=t(615168),a=t(N),o=t(871552),s=t(974208);return{rgbgreen:t(0),delhvsqsum:n,dirwts0:t(205056),dirwts1:t(307584),vcd:r,hcd:t(512640),vcdalt:i,hcdalt:t(717696),cddiffsq:a,hvwt:t(922880),dgrb0:i,dgrb1:t(666368),delp:a,delm:o,rbint:o,dgrb2:s,dgintv:s,dginth:t(1076736),dgrbsq1m:t(1179264),dgrbsq1p:t(1230592),cfa:t(1281920),pmwt:n,rbm:r,rbp:t(461440),nyquist:new Uint8Array(e,1384448),nyquist2:new Uint8Array(e,N),nyqutest:t(1397376)}}let U=(e,t)=>e[(t&1)<<1]&1;function se(e,t){let{width:n,height:r,cfa:i}=e,a=s(1/e.clipGain),o=s(.8/e.clipGain),c=oe();for(let s=-16;s<r;s+=128)for(let l=-16;l<n;l+=128){c.nyquist.fill(0,240,12560);let u=Math.min(s+160,r+16)-s,d=Math.min(l+160,n+16)-l;ce(c,e,s,l,u,d),le(c,u,d),ue(c,i,u,d,o),de(c,i,u,d,a),fe(c,i,u,d),pe(c,i,u,d);let f=me(c,i,u,d);he(c,i,u,d),f&&ge(c,i,f),_e(c,i,u,d),ve(c,i,u,d,a),ye(c,i,u,d),be(c,i,u,d,a),xe(c,i,u,d),we(c,i,t,n,s,l,u,d)}}function ce(e,t,n,r,i,a){let{cfa:o,rgbgreen:s}=e,{width:c,height:l,data:u}=t,d=n+i,f=r+a,p=n<0?16:0,m=r<0?16:0,h=d>l?l-n:i,g=f>c?c-r:a;if(p>0)for(let e=0;e<16;e++){let t=32-e+n;for(let n=m;n<g;n++){let i=e*160+n;o[i]=u[t*c+n+r]/65535,s[i]=o[i]}}for(let e=p;e<h;e++){let t=e+n;for(let n=m;n<g;n++){let i=e*160+n;o[i]=u[t*c+n+r]/65535,s[i]=o[i]}}if(h<i)for(let e=0;e<16;e++){let t=l-e-2;for(let n=m;n<g;n++){let i=(h+e)*160+n;o[i]=u[t*c+r+n]/65535,s[i]=o[i]}}if(m>0)for(let e=p;e<h;e++){let t=e+n;for(let n=0;n<16;n++){let i=e*160+n;o[i]=u[t*c+32-n+r]/65535,s[i]=o[i]}}if(g<a)for(let e=p;e<h;e++)for(let t=0;t<16;t++){let r=e*160+g+t;o[r]=u[(n+e)*c+c-t-2]/65535,s[r]=o[r]}if(p>0&&m>0)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=e*160+t;o[n]=u[(32-e)*c+32-t]/65535,s[n]=o[n]}if(h<i&&g<a)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=(h+e)*160+g+t;o[n]=u[(l-e-2)*c+c-t-2]/65535,s[n]=o[n]}if(p>0&&g<a)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=e*160+g+t;o[n]=u[(32-e)*c+c-t-2]/65535,s[n]=o[n]}if(h<i&&m>0)for(let e=0;e<16;e++)for(let t=0;t<16;t++){let n=(h+e)*160+t;o[n]=u[(l-e-2)*c+32-t]/65535,s[n]=o[n]}}function le(e,t,n){let{cfa:r,dirwts0:i,dirwts1:a,delhvsqsum:o}=e;for(let e=2;e<t-2;e++)for(let t=2,c=e*160+t;t<n-2;t++,c++){let e=r[c],t=Math.abs(s(r[c+1]-r[c-1])),n=Math.abs(s(r[c+160]-r[c-160]));i[c]=s(s(d+Math.abs(s(r[c+320]-e)))+Math.abs(s(e-r[c-320])))+n,a[c]=s(s(d+Math.abs(s(r[c+2]-e)))+Math.abs(s(e-r[c-2])))+t,o[c]=B(t)+B(n)}}function ue(e,t,n,r,i){let{cfa:a,dirwts0:o,dirwts1:c,vcd:l,hcd:u,vcdalt:f,hcdalt:m,dgintv:h,dginth:g}=e;for(let e=4;e<n-4;e++){let n=U(t,e)!==0;for(let t=4,_=e*160+t;t<r-4;t++,_++){let e=a[_],t=s(d+e),r=o[_-320],v=o[_+320],y=o[_],b=c[_-2],x=c[_+2],S=c[_],C=s(s(a[_-160]*s(r+y))/s(s(r*t)+s(y*s(d+a[_-320])))),w=s(s(a[_+160]*s(v+y))/s(s(v*t)+s(y*s(d+a[_+320])))),T=s(s(a[_-1]*s(b+S))/s(s(b*t)+s(S*s(d+a[_-2])))),E=s(s(a[_+1]*s(x+S))/s(s(x*t)+s(S*s(d+a[_+2])))),D=s(a[_-160]+L(s(e-a[_-320]))),O=s(a[_+160]+L(s(e-a[_+320]))),k=s(a[_-1]+L(s(e-a[_-2]))),A=s(a[_+1]+L(s(e-a[_+2]))),j=Math.abs(s(1-C))<p?s(e*C):D,M=Math.abs(s(1-w))<p?s(e*w):O,N=Math.abs(s(1-T))<p?s(e*T):k,P=Math.abs(s(1-E))<p?s(e*E):A,F=s(c[_-1]/s(c[_-1]+c[_+1])),I=s(o[_-160]/s(o[_+160]+o[_-160])),ee=s(1-I),te=s(1-F),ne=s(s(I*O)+s(ee*D)),re=s(s(F*A)+s(te*k));n?(l[_]=e-s(s(I*M)+s(ee*j)),u[_]=e-s(s(F*P)+s(te*N)),f[_]=e-ne,m[_]=e-re):(l[_]=s(s(I*M)+s(ee*j))-e,u[_]=s(s(F*P)+s(te*N))-e,f[_]=ne-e,m[_]=re-e),n=!n,(e>i||ne>i||re>i)&&(j=D,M=O,N=k,P=A,l[_]=f[_],u[_]=m[_]);let ie=B(s(D-O)),ae=B(s(j-M)),R=B(s(k-A)),z=B(s(N-P));h[_]=ae<ie?ae:ie,g[_]=z<R?z:R}}}function de(e,t,n,r,i){let{cfa:a,vcd:o,hcd:c,vcdalt:l,hcdalt:u,cddiffsq:f}=e;for(let e=4;e<n-4;e++)for(let n=4,p=e*160+n,m=U(t,e);n<r-4;n++,p++){let e=c[p-2],t=c[p],n=c[p+2],r=s(s(3*s(s(B(e)+B(t))+B(n)))-B(s(s(e+t)+n))),h=u[p-2],g=u[p],_=u[p+2],v=s(s(3*s(s(B(h)+B(g))+B(_)))-B(s(s(h+g)+_))),y=o[p-320],b=o[p],x=o[p+320],S=s(s(3*s(s(B(y)+B(b))+B(x)))-B(s(s(y+b)+x))),C=l[p-320],w=l[p],T=l[p+320],E=s(s(3*s(s(B(C)+B(w))+B(T)))-B(s(s(C+w)+T)));v<r&&(c[p]=u[p]),E<S&&(o[p]=l[p]);let D=a[p];if(m){let e=s(-c[p]+D),t=s(-o[p]+D);if(c[p]>0){let t=c[p];if(s(3*t)>s(e+D))c[p]=-z(e,a[p-1],a[p+1])+D;else{let n=s(1-s(s(3*t)/s(s(d+e)+D)));c[p]=s(n*t)+s(s(1-n)*s(-z(e,a[p-1],a[p+1])+D))}}if(o[p]>0){let e=o[p];if(s(3*e)>s(t+D))o[p]=-z(t,a[p-160],a[p+160])+D;else{let n=s(1-s(s(3*e)/s(s(d+t)+D)));o[p]=s(n*e)+s(s(1-n)*s(-z(t,a[p-160],a[p+160])+D))}}e>i&&(c[p]=-z(e,a[p-1],a[p+1])+D),t>i&&(o[p]=-z(t,a[p-160],a[p+160])+D)}else{let e=s(c[p]+D),t=s(o[p]+D);if(c[p]<0){let t=c[p];if(s(3*t)<-s(e+D))c[p]=z(e,a[p-1],a[p+1])-D;else{let n=s(1+s(s(3*t)/s(s(d+e)+D)));c[p]=s(n*t)+s(s(1-n)*s(z(e,a[p-1],a[p+1])-D))}}if(o[p]<0){let e=o[p];if(s(3*e)<-s(t+D))o[p]=z(t,a[p-160],a[p+160])-D;else{let n=s(1+s(s(3*e)/s(s(d+t)+D)));o[p]=s(n*e)+s(s(1-n)*s(z(t,a[p-160],a[p+160])-D))}}e>i&&(c[p]=z(e,a[p-1],a[p+1])-D),t>i&&(o[p]=z(t,a[p-160],a[p+160])-D),f[p]=B(s(o[p]-c[p]))}m=+!m}}function fe(e,t,n,r){let{vcd:i,hcd:a,dirwts0:o,dirwts1:c,dgintv:l,dginth:u,hvwt:d}=e;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),p=e*160+n;n<r-6;n+=2,p+=2){let e=i[p],t=i[p-160],n=i[p-320],r=i[p-480],m=i[p+160],h=i[p+320],g=i[p+480],_=a[p],v=a[p-1],y=a[p-2],b=a[p-3],x=a[p+1],S=a[p+2],C=a[p+3],w=V(e,t,n,r),T=V(e,m,h,g),E=V(_,v,y,b),D=V(_,x,S,C),O=V(B(s(e-w)),B(s(t-w)),B(s(n-w)),B(s(r-w))),k=V(B(s(e-T)),B(s(m-T)),B(s(h-T)),B(s(g-T))),A=V(B(s(_-E)),B(s(v-E)),B(s(y-E)),B(s(b-E))),j=V(B(s(_-D)),B(s(x-D)),B(s(S-D)),B(s(C-D))),M=s(c[p-1]/s(c[p-1]+c[p+1])),N=s(o[p-160]/s(o[p+160]+o[p-160])),P=s(1-N),F=s(1-M),I=s(s(f+s(N*k))+s(P*O)),ee=s(s(f+s(M*j))+s(F*A));O=s(s(l[p]+l[p-160])+l[p-320]),k=s(s(l[p]+l[p+160])+l[p+320]),A=s(s(u[p]+u[p-1])+u[p-2]),j=s(s(u[p]+u[p+1])+u[p+2]);let te=s(s(f+s(N*k))+s(P*O)),ne=s(s(f+s(M*j))+s(F*A)),re=s(ee/s(I+ee)),ie=s(ne/s(te+ne));s(s(.5-re)*s(.5-ie))>0&&Math.abs(s(.5-ie))<Math.abs(s(.5-re))?d[p>>1]=re:d[p>>1]=ie}}function pe(e,t,n,r){let{cddiffsq:i,delhvsqsum:a,nyqutest:o}=e;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),u=e*160+n;n<r-6;n+=2,u+=2){let e=s(m*i[u]);e=s(e+s(h*V(i[u-161],i[u+c],i[u-c],i[u+161]))),e=s(e+s(g*V(i[u-320],i[u-2],i[u+2],i[u+320]))),e=s(e+s(_*V(i[u-322],i[u+l],i[u-l],i[u+322])));let t=s(v*a[u]);t=s(t+s(y*V(a[u-160],a[u+1],a[u-1],a[u+160]))),t=s(t+s(b*V(a[u-161],a[u+c],a[u-c],a[u+161]))),t=s(t+s(x*V(a[u-320],a[u-2],a[u+2],a[u+320])));let n=s(s(s(s(V(a[u-320-1],a[u-320+1],a[u-160-2],a[u-160+2])+a[u+160-2])+a[u+160+2])+a[u+320-1])+a[u+320+1]);t=s(t+s(S*n)),t=s(t+s(C*V(a[u-322],a[u+l],a[u-l],a[u+322]))),o[u>>1]=e-t}}function me(e,t,n,r){let{nyqutest:i,nyquist:a,nyquist2:o,cfa:l,hvwt:u}=e,d=0,p=0,m=161,h=0;for(let e=6;e<n-6;e++)for(let n=6+U(t,e),o=e*160+n;n<r-6;n+=2,o+=2)i[o>>1]>0&&(a[o>>1]=1,d||=e,p=e,m=m>n?n:m,h=h<n?n:h);if(d===p||m===h)return null;p++,h++,m-=m&1,d=Math.max(8,d),p=Math.min(n-8,p),m=Math.max(8,m),h=Math.min(r-8,h),o.fill(0,320,12480);for(let e=d;e<p;e++)for(let n=e*160+m+U(t,e);n<e*160+h;n+=2){let e=a[n-320>>1]+a[n-161>>1]+a[n+c>>1]+a[n-2>>1]+a[n+2>>1]+a[n-c>>1]+a[n+161>>1]+a[n+320>>1];o[n>>1]=e>4?1:e<4?0:a[n>>1]}for(let e=d;e<p;e++)for(let n=e*160+m+U(t,e);n<e*160+h;n+=2){if(!o[n>>1])continue;let e=0,t=0,r=0,i=0,a=0,c=0;for(let u=-6;u<7;u+=2){let d=n+u*160-6;for(let n=-6;n<7;n+=2,d+=2)if(o[d>>1]){let n=l[d],o=l[d-1],u=l[d+1],f=l[d-160],p=l[d+160];e=s(e+n),t=s(t+s(o+u)),r=s(r+s(f+p)),i=s(i+s(B(s(n-o))+B(s(n-u)))),a=s(a+s(B(s(n-f))+B(s(n-p)))),c=s(c+1)}}t=s(e-L(t)),r=s(e-L(r)),c=L(c);let d=s(f+Math.abs(s(s(c*i)-s(t*t)))),p=s(f+Math.abs(s(s(c*a)-s(r*r))));u[n>>1]=d/s(p+d)}return{startRow:d,endRow:p,startCol:m,endCol:h}}function he(e,t,n,r){let{hvwt:i,hcd:a,vcd:o,cfa:l,rgbgreen:u,dgrb0:d,dgrb2:f,nyquist2:p}=e;for(let e=8;e<n-8;e++)for(let n=e*160+8+U(t,e);n<e*160+r-8;n+=2){let e=n>>1,t=ae(V(i[n-161>>1],i[n+c>>1],i[n-c>>1],i[n+161>>1])),r=i[e],m=Math.abs(s(.5-r))<Math.abs(s(.5-t))?t:r;i[e]=m;let h=a[n];if(d[e]=s(m*s(o[n]-h))+h,u[n]=l[n]+d[e],p[e]){let t=u[n];f[2*e]=B(s(t-L(s(u[n-1]+u[n+1])))),f[2*e+1]=B(s(t-L(s(u[n-160]+u[n+160]))))}else f[2*e]=0,f[2*e+1]=0}}function ge(e,t,n){let{nyquist2:r,dgrb2:i,dgrb0:a,hcd:o,vcd:u,cfa:d,rgbgreen:p}=e;for(let e=n.startRow;e<n.endRow;e++)for(let m=e*160+n.startCol+U(t,e);m<e*160+n.endCol;m+=2){let e=m>>1;if(!r[e])continue;let t=2*(m-161>>1),n=2*(m+c>>1),h=2*(m-c>>1),g=2*(m+161>>1),_=2*(m-320>>1),v=2*(m-2>>1),y=2*(m+2>>1),b=2*(m+320>>1),x=2*(m-322>>1),S=2*(m+l>>1),C=2*(m-l>>1),w=2*(m+322>>1),T=s(f+s(s(s(s(E*i[2*e])+s(D*V(i[t],i[n],i[h],i[g])))+s(O*V(i[_],i[v],i[y],i[b])))+s(k*V(i[x],i[S],i[C],i[w])))),A=s(f+s(s(s(s(E*i[2*e+1])+s(D*V(i[t+1],i[n+1],i[h+1],i[g+1])))+s(O*V(i[_+1],i[v+1],i[y+1],i[b+1])))+s(k*V(i[x+1],i[S+1],i[C+1],i[w+1]))));a[e]=s(s(o[m]*A)+s(u[m]*T))/s(A+T),p[m]=d[m]+a[e]}}function _e(e,t,n,r){let{cfa:i,delp:a,delm:o,dgrbsq1p:l,dgrbsq1m:u}=e;for(let e=6;e<n-6;e++)if(U(t,e)===0)for(let t=6,n=e*160+t;t<r-6;t+=2,n+=2){let e=n>>1;a[e]=Math.abs(s(i[n+c]-i[n-c])),o[e]=Math.abs(s(i[n+161]-i[n-161]));let t=i[n+1];l[e]=B(s(t-i[n+1-c]))+B(s(t-i[n+1+c])),u[e]=B(s(t-i[n+1-161]))+B(s(t-i[n+1+161]))}else for(let t=6,n=e*160+t;t<r-6;t+=2,n+=2){let e=n>>1,t=i[n];l[e]=B(s(t-i[n-c]))+B(s(t-i[n+c])),u[e]=B(s(t-i[n-161]))+B(s(t-i[n+161])),a[e]=Math.abs(s(i[n+1+c]-i[n+1-c])),o[e]=Math.abs(s(i[n+1+161]-i[n+1-161]))}}function ve(e,t,n,r,i){let{cfa:a,delp:o,delm:u,dgrbsq1p:m,dgrbsq1m:h,rbm:g,rbp:_,pmwt:v}=e;for(let e=8;e<n-8;e++)for(let n=8+U(t,e),y=e*160+n,b=y>>1;n<r-8;n+=2,y+=2,b++){let e=a[y],t=s(d+e),n=s(R(a[y+161])/s(t+a[y+322])),r=s(R(a[y-161])/s(t+a[y-322])),x=s(R(a[y+c])/s(t+a[y+l])),S=s(R(a[y-c])/s(t+a[y-l])),C=Math.abs(s(1-n))<p?s(e*n):s(a[y+161]+L(s(e-a[y+322]))),E=Math.abs(s(1-r))<p?s(e*r):s(a[y-161]+L(s(e-a[y-322]))),D=Math.abs(s(1-x))<p?s(e*x):s(a[y+c]+L(s(e-a[y+l]))),O=Math.abs(s(1-S))<p?s(e*S):s(a[y-c]+L(s(e-a[y-l]))),k=s(s(s(d+u[b])+u[y+161>>1])+u[y+322>>1]),A=s(s(s(d+u[b])+u[y-161>>1])+u[y-322>>1]),j=s(s(s(d+o[b])+o[y+c>>1])+o[y+l>>1]),M=s(s(s(d+o[b])+o[y-c>>1])+o[y-l>>1]);g[b]=s(s(k*E)+s(A*C))/s(k+A),_[b]=s(s(j*O)+s(M*D))/s(j+M);let N=s(f+s(s(w*V(h[y-160>>1],h[y-1>>1],h[y+1>>1],h[y+160>>1]))+s(T*s(s(s(s(V(h[y-320-1>>1],h[y-320+1>>1],h[y-2-160>>1],h[y+2-160>>1])+h[y-2+160>>1])+h[y+2+160>>1])+h[y+320-1>>1])+h[y+320+1>>1])))),P=s(f+s(s(w*V(m[y-160>>1],m[y-1>>1],m[y+1>>1],m[y+160>>1]))+s(T*s(s(s(s(V(m[y-320-1>>1],m[y-320+1>>1],m[y-2-160>>1],m[y+2-160>>1])+m[y-2+160>>1])+m[y+2+160>>1])+m[y+320-1>>1])+m[y+320+1>>1]))));v[b]=N/s(P+N);let F=_[b];if(F<e){if(R(F)<e)_[b]=z(F,a[y-c],a[y+c]);else{let t=s(R(s(e-F))/s(s(d+F)+e));_[b]=s(t*F)+s(s(1-t)*z(F,a[y-c],a[y+c]))}}let I=g[b];if(I<e){if(R(I)<e)g[b]=z(I,a[y-161],a[y+161]);else{let t=s(R(s(e-I))/s(s(d+I)+e));g[b]=s(t*I)+s(s(1-t)*z(I,a[y-161],a[y+161]))}}F=_[b],F>i&&(_[b]=z(F,a[y-c],a[y+c])),I=g[b],I>i&&(g[b]=z(I,a[y-161],a[y+161]))}}function ye(e,t,n,r){let{pmwt:i,cfa:a,rbm:o,rbp:l,rbint:u}=e;for(let e=10;e<n-10;e++)for(let n=10+U(t,e),d=e*160+n,f=d>>1;n<r-10;n+=2,d+=2,f++){let e=ae(V(i[d-161>>1],i[d+c>>1],i[d-c>>1],i[d+161>>1]));Math.abs(s(.5-i[f]))<Math.abs(s(.5-e))&&(i[f]=e);let t=i[f];u[f]=L(s(s(a[d]+s(o[f]*s(1-t)))+s(l[f]*t)))}}function be(e,t,n,r,i){let{hvwt:a,pmwt:o,rbint:c,cfa:l,dirwts0:u,dirwts1:f,rgbgreen:m,dgrb0:h}=e;for(let e=12;e<n-12;e++)for(let n=12+U(t,e),g=e*160+n,_=g>>1;n<r-12;n+=2,g+=2,_++){let e=a[_];if(Math.abs(s(.5-o[_]))<Math.abs(s(.5-e)))continue;let t=c[_],n=s(d+t),r=c[_-160],v=c[_+160],y=c[_-1],b=c[_+1],x=s(l[g-160]*2/s(n+r)),S=s(l[g+160]*2/s(n+v)),C=s(l[g-1]*2/s(n+y)),w=s(l[g+1]*2/s(n+b)),T=Math.abs(s(1-x))<p?s(t*x):s(l[g-160]+L(s(t-r))),E=Math.abs(s(1-S))<p?s(t*S):s(l[g+160]+L(s(t-v))),D=Math.abs(s(1-C))<p?s(t*C):s(l[g-1]+L(s(t-y))),O=Math.abs(s(1-w))<p?s(t*w):s(l[g+1]+L(s(t-b))),k=u[g-160],A=u[g+160],j=f[g-1],M=f[g+1],N=s(s(s(k*E)+s(A*T))/s(A+k)),P=s(s(s(j*O)+s(M*D))/s(j+M));if(N<t){if(s(2*N)<t)N=z(N,l[g-160],l[g+160]);else{let e=s(2*s(t-N)/s(s(d+N)+t));N=s(s(e*N)+s(s(1-e)*z(N,l[g-160],l[g+160])))}}if(P<t){if(s(2*P)<t)P=z(P,l[g-1],l[g+1]);else{let e=s(2*s(t-P)/s(s(d+P)+t));P=s(s(e*P)+s(s(1-e)*z(P,l[g-1],l[g+1])))}}P>i&&(P=z(P,l[g-1],l[g+1])),N>i&&(N=z(N,l[g-160],l[g+160])),m[g]=s(P*s(1-e))+s(N*e),h[_]=m[g]-l[g]}}function xe(e,t,n,r){let{dgrb0:i,dgrb1:a}=e,o,l;t[0]===1?t[1]===0?(l=0,o=1):(l=1,o=0):t[0]===0?(l=0,o=0):(l=1,o=1);for(let e=13-l;e<n-12;e+=2)for(let t=e*160+13-o>>1;t<e*160+r-12>>1;t++)a[t]=i[t],i[t]=0;for(let e=14;e<n-14;e++){let n=14+U(t,e),o=t[(e&1)<<1|n&1]>>1?i:a;for(let t=n,i=e*160+t;t<r-14;t+=2,i+=2){let e=o[i-161>>1],t=o[i+161>>1],n=o[i+c>>1],r=o[i-c>>1],a=o[i-483>>1],l=o[i+483>>1],f=o[i+u>>1],p=o[i-u>>1],m=s(1/s(s(s(d+Math.abs(s(e-t)))+Math.abs(s(e-a)))+Math.abs(s(t-a)))),h=s(1/s(s(s(d+Math.abs(s(n-r)))+Math.abs(s(n-f)))+Math.abs(s(r-f)))),g=s(1/s(s(s(d+Math.abs(s(r-n)))+Math.abs(s(r-l)))+Math.abs(s(n-p)))),_=s(1/s(s(s(d+Math.abs(s(t-e)))+Math.abs(s(t-p)))+Math.abs(s(e-l)))),v=s(s(s(s(A*e)-s(j*a))-s(M*o[i-161-2>>1]))-s(M*o[i-161-320>>1])),y=s(s(s(s(A*n)-s(j*f))-s(M*o[i+c+2>>1]))-s(M*o[i+c+320>>1])),b=s(s(s(s(A*r)-s(j*p))-s(M*o[i-c-2>>1]))-s(M*o[i-c-320>>1])),x=s(s(s(s(A*t)-s(j*l))-s(M*o[i+161+2>>1]))-s(M*o[i+161+320>>1]));o[i>>1]=s(s(s(s(m*v)+s(h*y))+s(g*b))+s(_*x))/V(m,h,g,_)}}}function Se(e,t){return s(1/s(s(s(s(e[t-160>>1]+2)-e[t+1>>1])-e[t-1>>1])+e[t+160>>1]))}function Ce(e,t,n){let r=n-160>>1,i=n+1>>1,a=n-1>>1,o=n+160>>1;return s(s(s(s(e[r]*t[r])+s(s(1-e[i])*t[i]))+s(s(1-e[a])*t[a]))+s(e[o]*t[o]))}function we(e,t,n,r,i,a,o,c){let{rgbgreen:l,hvwt:u,dgrb0:d,dgrb1:f}=e,{red:p,green:m,blue:h}=n;for(let e=16;e<o-16;e++){let n=(e+i)*r+a+16,o=e*160+16,m=e*160+c-16-(c&1);if(U(t,e)===1){for(;o<m;o++,n++){let e=Se(u,o);p[n]=H(s(65535*s(l[o]-s(Ce(u,d,o)*e)))),h[n]=H(s(65535*s(l[o]-s(Ce(u,f,o)*e)))),o++,n++,p[n]=H(s(65535*s(l[o]-d[o>>1]))),h[n]=H(s(65535*s(l[o]-f[o>>1])))}if(c&1){let e=Se(u,o);p[n]=H(s(65535*s(l[o]-s(Ce(u,d,o)*e)))),h[n]=H(s(65535*s(l[o]-s(Ce(u,f,o)*e))))}}else{for(;o<m;o++,n++){p[n]=H(s(65535*s(l[o]-d[o>>1]))),h[n]=H(s(65535*s(l[o]-f[o>>1]))),o++,n++;let e=Se(u,o);p[n]=H(s(65535*s(l[o]-s(Ce(u,d,o)*e)))),h[n]=H(s(65535*s(l[o]-s(Ce(u,f,o)*e))))}c&1&&(p[n]=H(s(65535*s(l[o]-d[o>>1]))),h[n]=H(s(65535*s(l[o]-f[o>>1]))))}}for(let e=16;e<o-16;e++){let t=(e+i)*r+a;for(let n=16;n<c-16;n++)m[t+n]=H(s(65535*l[e*160+n]))}}let Te=(e,t,n)=>Math.fround(Math.fround(e*Math.fround(t-n))+n);function Ee(e,t,n,r,i,a=0){for(let o of[`red`,`green`,`blue`]){let s=e[o],c=t[o];for(let e=r;e<i;e++)s[e]=Te(n[e],s[e],c[e-a])}}function De(e){let t=e<2.5?3.97156-4.14554*Math.sqrt(1-.26891*e):.98711*e-.9633,n=1.57825+2.44413*t+1.4281*t*t+.422205*t*t*t,r=2.44413*t+2.85619*t*t+1.26661*t*t*t,i=-1.4281*t*t-1.26661*t*t*t,a=.422205*t*t*t,o=1-(r+i+a)/n;r/=n,i/=n,a/=n;let s=Float64Array.of(-a*r+1-a*a-i,(a+r)*(i+a*r),a*(r+a*i),r+a*i,-(i-1)*(i+a*r),-(a*r+a*a+i-1)*a,a*r+i+r*r-i*i,r*i+a*i*i-r*a*a-a*a*a-a*i+a,a*(r+a*i));for(let e=0;e<9;e++)s[e]/=(1+r-i+a)*(1+i+(r-a)*a);return{B:o,b1:r,b2:i,b3:a,M:s}}function Oe(e,t,n,r,i,a,o){let{B:s,b1:c,b2:l,b3:u,M:d}=a,f=d[0],p=d[1],m=d[2],h=d[3],g=d[4],_=d[5],v=d[6],y=d[7],b=d[8];for(let r=0;r<i;r++){let a=e[t+r],d=s*a+c*a+l*a+u*a,f=s*e[t+r+n]+c*d+l*a+u*a;o[r]=d,o[i+r]=f,o[2*i+r]=s*e[t+r+2*n]+c*f+l*d+u*a}for(let a=3;a<r;a++){let r=a*i,d=t+a*n;for(let t=0;t<i;t++){let n=r+t;o[n]=s*e[d+t]+c*o[n-i]+l*o[n-2*i]+u*o[n-3*i]}}let x=(r-1)*i;for(let a=0;a<i;a++){let d=e[t+(r-1)*n+a],S=o[x+a]-d,C=o[x-i+a]-d,w=o[x-2*i+a]-d,T=d+f*S+p*C+m*w,E=d+h*S+g*C+_*w,D=d+v*S+y*C+b*w;o[x+a]=T;let O=s*o[x-i+a]+c*T+l*E+u*D;o[x-i+a]=O,o[x-2*i+a]=s*o[x-2*i+a]+c*O+l*T+u*E}for(let e=r-4;e>=0;e--){let t=e*i;for(let e=0;e<i;e++){let n=t+e;o[n]=s*o[n]+c*o[n+i]+l*o[n+2*i]+u*o[n+3*i]}}for(let a=0;a<r;a++){let r=a*i,s=t+a*n;for(let t=0;t<i;t++)e[s+t]=o[r+t]}}function ke(e){if(!(e>=.6&&e<25))throw RangeError(`gaussianBlur takes sigma 0.6 to 25, not ${e}`)}function Ae(e,t,n,r,i){ke(i);let a=De(i),o=new Float64Array(t);for(let i=n;i<r;i++)Oe(e,i*t,1,t,1,a,o)}function je(e,t,n,r,i,a){ke(a);let o=De(a),s=new Float64Array(n*8);for(let a=r;a<i;a+=8)Oe(e,a,t,n,Math.min(8,i-a),o,s)}function Me(e,t,n,r){Ae(e,t,0,n,r),je(e,t,n,0,t,r)}let W=Math.fround,Ne=65535,Pe=24389/27,Fe=W(327.68),Ie=W(.212671),Le=W(.71516),Re=W(.072169),ze=null;function Be(){if(ze)return ze;let e=/* @__PURE__ */ new Float32Array(65536),t=0;for(;t<=580;t++)e[t]=327.68*(Pe*t/Ne);for(;t<65536;t++)e[t]=327.68*(116*Math.cbrt(t/Ne)-16);return ze=e,e}let Ve=/* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(4)),He=e=>(Ve.setFloat32(0,e),Ve.getInt32(0)),Ue=e=>(Ve.setInt32(0,e),Ve.getFloat32(0));function We(e){let t=e<W(5421010862427522e-35),n=t?W(W(0x10000000000000000)*e):e,r=He(n)>>23&255;return t?r-190:r-126}function Ge(e,t){let n=t>>31;n=(n+t>>6)-n<<4;let r=t-(n<<2),i=Ue(n+127<<23);i=W(i*i);let a=W(W(e*i)*i);return W(a*Ue(r+127<<23))}let Ke=W(1.2599210498948732),qe=W(1.5874010519681996),Je=W(2/3);function Ye(e){let t=We(e),n=Ge(e,-t),r=(t+6144)%3,i=r===1?Ke:r===2?qe:1;i=Ge(i,Math.trunc((t+6144)/3)-2048),i=Ue(He(i)^He(n)&1<<31),n=Math.abs(n);let a=W(-.6015644669532776);a=W(W(a*n)+W(2.8208892345428467)),a=W(W(a*n)+W(-5.532182216644287)),a=W(W(a*n)+W(5.8982625007629395)),a=W(W(a*n)+W(-3.809541702270508)),a=W(W(a*n)+W(2.224125623703003));let o=W(W(n*a)*a);return o=W(W(o-W(W(Je*o)*W(W(o*a)-1)))*i),o}function Xe(e,t){if(e<0)return W(Fe*(Pe*e/Ne));if(e>65535)return W(Fe*W(W(116*Ye(W(e/Ne)))-16));let n=Math.trunc(e);e>65534&&(n=65534);let r=t[n];return W(r+W(W(t[n+1]-r)*W(e-n)))}function Ze(e,t,n,r){let i=Be();for(let a=0;a<r.length;a++)r[a]=Xe(W(W(W(Ie*e[a])+W(Le*t[a]))+W(Re*n[a])),i)}function Qe(e,t){let n=e*t;return{red:new Float32Array(n),green:new Float32Array(n),blue:new Float32Array(n)}}let $e=Math.fround;function et(e,t,n,r,i,a,o){let s=0,c=0,l=0,u=0,d=0,f=0,p=a>0?a-1:0,m=a+2<n?a+2:n,h=o>0?o-1:0,g=o+2<t?o+2:t;for(let n=p;n<m;n++){let i=(n&1)<<1;for(let a=h;a<g;a++){let o=e[n*t+a],p=r[i|a&1];p===0?(s=$e(s+o),u++):p===1?(c=$e(c+o),d++):(l=$e(l+o),f++)}}let _=a*t+o,v=r[(a&1)<<1|o&1];i.red[_]=v===0?e[_]:s/u,i.green[_]=v===1?e[_]:c/d,i.blue[_]=v===2?e[_]:l/f}function tt(e,t,n){let{width:r,height:i,cfa:a,data:o}=e;for(let e=0;e<i;e++){for(let s=0;s<t;s++)et(o,r,i,a,n,e,s);for(let s=r-t;s<r;s++)et(o,r,i,a,n,e,s)}for(let e=0;e<t;e++)for(let s=t;s<r-t;s++)et(o,r,i,a,n,e,s);for(let e=i-t;e<i;e++)for(let s=t;s<r-t;s++)et(o,r,i,a,n,e,s)}let G=Math.fround;function nt(e){let t=0;for(let n=0;n<8;n++)for(let r=0;r<2;r++)t|=e[(n&1)*2+r]<<2*(n*2+r);return t|=(t>>>2&572662306|t<<2&2290649224)&t<<1,t>>>0}function rt(e,t,n,r){let i=(t,n)=>e>>>((t<<1&14)+(n&1)<<1)&3,a=i(n,r),o=e=>{let o=[],s=[],c=0;for(let a=-1;a<=1;a++)for(let l=-1;l<=1;l++){let u=+(a===0)+ +(l===0);u!==2&&i(n+a,r+l)===e&&(o.push(t*a+l),s.push(1<<u),c+=1<<u)}return{own:a===e,offsets:Int32Array.from(o),weights:Float64Array.from(s),scale:G(1/c)}};return{colour:a,green1:o(1),green3:o(3)}}function it(e,t,n,r,i,a,o){let s=(r&3)*t,c=r>0&&r<n-1;for(let n=0;n<2;n++){let l=i[(r&7)*2+n];for(let i=0;i<2;i++){let u=i===0?a:o,{own:d,offsets:f,weights:p,scale:m}=i===0?l.green1:l.green3;if(d){for(let i=n;i<t;i+=2)u[s+i]=e[r*t+i];continue}let h=f.length;for(let i=n;i<t;i+=2){if(!c||i===0||i===t-1){u[s+i]=0;continue}let n=r*t+i,a=0;for(let t=0;t<h;t++)a=G(a+e[n+f[t]]*p[t]);u[s+i]=a*m}}}}let at=(e,t,n,r,i)=>e?t[i]:G(n[i]+r[i]);function ot(e,t,n,r,i,a,o){let s=(n-1&3)*t,c=(n&3)*t,l=(n+1&3)*t;for(let u=0;u<2;u++){let{colour:d}=r[(n&7)*2+u],f=(d&1)==1,p=d===1?a:i;for(let r=2+u;r<t-2;r+=2){let u=n*t+r,d=u-2*t,m=u-t,h=u+t,g=u+2*t,_=0,v=0,y=0,b=0,x=0,S=0,C=0,w=0,T;_=G(_+G(Math.abs(G(e[d-2]-e[u]))*2)),v=G(v+Math.abs(G(e[d-1]-e[u-1]))),_=G(_+G(Math.abs(G(e[d-1]-e[u+1]))*2)),v=G(v+G(Math.abs(G(e[d]-e[u]))*2)),y=G(y+G(Math.abs(G(e[d+1]-e[u-1]))*2)),v=G(v+Math.abs(G(e[d+1]-e[u+1]))),y=G(y+G(Math.abs(G(e[d+2]-e[u]))*2)),w=G(w+Math.abs(G(e[m-2]-e[m]))),_=G(_+G(Math.abs(G(e[m-2]-e[h]))*2)),T=Math.abs(G(e[m-1]-e[m+1])),b=G(b+T),w=G(w+T),T=Math.abs(G(e[m-1]-e[h-1])),v=G(v+T),S=G(S+T),T=G(Math.abs(G(e[m-1]-e[h+1]))*2),_=G(_+T),x=G(x+T),b=G(b+Math.abs(G(e[m]-e[m+2]))),C=G(C+G(Math.abs(G(e[m]-e[h-2]))*2)),T=G(Math.abs(G(e[m]-e[h]))*2),v=G(v+T),S=G(S+T),x=G(x+G(Math.abs(G(e[m]-e[h+2]))*2)),T=G(Math.abs(G(e[m+1]-e[h-1]))*2),y=G(y+T),C=G(C+T),T=Math.abs(G(e[m+1]-e[h+1])),v=G(v+T),S=G(S+T),y=G(y+G(Math.abs(G(e[m+2]-e[h]))*2)),w=G(w+G(Math.abs(G(e[u-2]-e[u]))*2)),T=G(Math.abs(G(e[u-1]-e[u+1]))*2),b=G(b+T),w=G(w+T),S=G(S+Math.abs(G(e[u-1]-e[g-1]))),x=G(x+G(Math.abs(G(e[u-1]-e[g+1]))*2)),b=G(b+G(Math.abs(G(e[u]-e[u+2]))*2)),C=G(C+G(Math.abs(G(e[u]-e[g-2]))*2)),S=G(S+G(Math.abs(G(e[u]-e[g]))*2)),x=G(x+G(Math.abs(G(e[u]-e[g+2]))*2)),C=G(C+G(Math.abs(G(e[u+1]-e[g-1]))*2)),S=G(S+Math.abs(G(e[u+1]-e[g+1]))),w=G(w+Math.abs(G(e[h-2]-e[h]))),T=Math.abs(G(e[h-1]-e[h+1])),b=G(b+T),w=G(w+T),b=G(b+Math.abs(G(e[h]-e[h+2])));let E=G(Math.min(_,v,y,b,x,S,C,w)+G(Math.max(_,v,y,b,x,S,C,w)*.5)),D=e[u],O=0,k=0,A=0;_<=E&&(O=G(O+G(D+e[d-2])),k=G(k+at(f,p,i,a,s+r-1)),A++),v<=E&&(O=G(O+G(D+e[d])),k=G(k+at(f,p,i,a,s+r)),A++),y<=E&&(O=G(O+G(D+e[d+2])),k=G(k+at(f,p,i,a,s+r+1)),A++),b<=E&&(O=G(O+G(D+e[u+2])),k=G(k+at(f,p,i,a,c+r+1)),A++),x<=E&&(O=G(O+G(D+e[g+2])),k=G(k+at(f,p,i,a,l+r+1)),A++),S<=E&&(O=G(O+G(D+e[g])),k=G(k+at(f,p,i,a,l+r)),A++),C<=E&&(O=G(O+G(D+e[g-2])),k=G(k+at(f,p,i,a,l+r-1)),A++),w<=E&&(O=G(O+G(D+e[u-2])),k=G(k+at(f,p,i,a,c+r-1)),A++),f&&(O=G(O*.5));let j=G(D+G(G(k-O)/(2*A)));o[u]=j>0?j:0}}}function st(e,t,n,r,i){let a=(r&1)<<1,o=n[a]===2||n[a|1]===2,s=o?i.blue:i.red,c=o?i.red:i.blue,l=i.green,u=(r-1)*t,d=r*t,f=(r+1)*t;for(let r=3;r<t-3;r++){let t=d+r;if(n[a|r&1]!==1){s[t]=e[t];let n=G(G(G(e[u+r-1]-l[u+r-1])+e[f+r-1])-l[f+r-1]),i=G(G(G(e[u+r+1]-l[u+r+1])+e[f+r+1])-l[f+r+1]),a=G(l[t]+G(G(n+i)*.25));c[t]=a>0?a:0}else{let n=G(l[t]+G(G(G(G(e[t-1]-l[t-1])+e[t+1])-l[t+1])/2));s[t]=n>0?n:0;let i=G(l[t]+G(G(G(G(e[u+r]-l[u+r])+e[f+r])-l[f+r])/2));c[t]=i>0?i:0}}}function ct(e,t){let{width:n,height:r,cfa:i,data:a}=e,o=nt(i),s=[];for(let e=0;e<8;e++)for(let t=0;t<2;t++)s.push(rt(o,n,e,t));let c=new Float32Array(4*n),l=new Float32Array(4*n);for(let e=1;e<Math.min(3,r-1);e++)it(a,n,r,e,s,c,l);for(let e=2;e<r-2;e++)it(a,n,r,e+1,s,c,l),ot(a,n,e,s,c,l,t.green),e-1>2&&st(a,n,i,e-1,t);tt(e,3,t)}let K=Math.fround,lt=2e3,ut=2e4,dt=K(.0625/K(327.68));function ft(e,t){let n=K(-16+K(K(16/t)*e));return K(.5*K(1+K(n/K(Math.sqrt(K(1+K(n*n)))))))}function pt(e,t,n,r){let i=n*t+r,a=K(e[i+1]-e[i-1]),o=K(e[i+t]-e[i-t]),s=K(e[i+2]-e[i-2]),c=K(e[i+2*t]-e[i-2*t]);return K(K(Math.sqrt(K(K(K(K(a*a)+K(o*o))+K(s*s))+K(c*c))))*dt)}function mt(e,t,n,r,i){let a=0;for(let o=n;o<n+i;o++)for(let n=r,s=o*t+n;n<r+i;n++,s++)a=K(a+e[s]);return K(a/(i*i))}function ht(e,t,n,r,i,a){let o=0;for(let s=n;s<n+i;s++)for(let n=r,c=s*t+n;n<r+i;n++,c++){let t=K(e[c]-a);o=K(o+K(t*t))}return K(o/K(i*i*a))}function gt(e,t){return e<lt||e>ut||t<.5?1/0:t}function _t(e,t,n,r,i){let a=mt(e,t,n,r,i);return a<lt||a>ut?1/0:gt(a,ht(e,t,n,r,i,a))}function vt(e,t,n,r,i,a,o){let s=r*r,c=0;for(;c+4<=a;c+=4){let a=0,l=0,u=0,d=0;for(let o=n;o<n+r;o++)for(let n=o*t+c*i,s=n+r;n<s;n++)a=K(a+e[n]),l=K(l+e[n+i]),u=K(u+e[n+2*i]),d=K(d+e[n+3*i]);a=K(a/s),l=K(l/s),u=K(u/s),d=K(d/s);let f=0,p=0,m=0,h=0;for(let o=n;o<n+r;o++)for(let n=o*t+c*i,s=n+r;n<s;n++){let t=K(e[n]-a),r=K(e[n+i]-l),o=K(e[n+2*i]-u),s=K(e[n+3*i]-d);f=K(f+K(t*t)),p=K(p+K(r*r)),m=K(m+K(o*o)),h=K(h+K(s*s))}o[c]=gt(a,K(f/K(s*a))),o[c+1]=gt(l,K(p/K(s*l))),o[c+2]=gt(u,K(m/K(s*u))),o[c+3]=gt(d,K(h/K(s*d)))}for(;c<a;c++)o[c]=_t(e,t,n,c*i,r)}function yt(e,t,n,r,i){let a=i-4,o=new Float32Array(a*a);for(let s=n+2;s<n+i-2;s++)for(let c=r+2;c<r+i-2;c++)o[(s-n-2)*a+c-r-2]=pt(e,t,s,c);let s=K(a*a/100),c=1;for(;c<100;c++){let e=K(c/100),t=0;for(let n=0;n<o.length;n++)t=K(t+ft(o[n],e));if(t<=s)break}return K((c+1)/100)}function bt(e,t,n){for(let r=0;r<2;r++){let i=80/(r+1),a=r===0?i:i/4,o=Math.max(0,Math.trunc(t/a)-3*r),s=Math.max(0,Math.trunc(n/a)-3*r),c=1/0,l=0,u=0,d=new Float64Array(o);for(let n=0;n<s;n++){vt(e,t,n*a,i,a,o,d);for(let e=0;e<o;e++){let t=d[e];t<c&&(c=t,l=n,u=e)}}if(!(c<=1||r===1))continue;let f=a*l,p=a*u;if(r===0)return yt(e,t,f,p,i);let m=Math.max(f-a,0),h=Math.max(p-a,0),g=Math.min(f+a,n-i),_=Math.min(p+a,t-i),v=1/0,y=0,b=0;for(let n=m;n<=g;n++)for(let r=h;r<=_;r++){let a=_t(e,t,n,r,i);a<v&&(v=a,y=n-m,b=r-h)}return v<=8?yt(e,t,m+y,h+b,i):0}return 0}function xt(e,t,n,r,i){let a=St(e,t,n,r,i),o=new Float32Array(t*n);return a===0?(o.fill(1),{blend:o,threshold:a}):(Ct(e,o,t,n,a,0,n),wt(o,t,n),Me(o,t,n,2),{blend:o,threshold:a})}function St(e,t,n,r,i){return i?bt(e,t,n):r}function Ct(e,t,n,r,i,a,o){for(let s=Math.max(2,a);s<Math.min(r-2,o);s++)for(let r=2,a=s*n+2;r<n-2;r++,a++)t[a]=ft(pt(e,n,s,r),i)}function wt(e,t,n){for(let n=0;n<2;n++)e.copyWithin(n*t+2,2*t+2,3*t-2);for(let r=n-2;r<n;r++)e.copyWithin(r*t+2,(n-3)*t+2,(n-2)*t-2);for(let r=0;r<n;r++){let n=r*t;e[n]=e[n+1]=e[n+2],e[n+t-2]=e[n+t-1]=e[n+t-3]}}function Tt(e,t,n,r,i){if(r===0&&!i)return{mask:null,threshold:0};let a=new Float32Array(t*n);Ze(e.red,e.green,e.blue,a);let{blend:o,threshold:s}=xt(a,t,n,K(r/100),i);return{mask:o,threshold:K(s*100)}}function Et(e,t,n,r,i){t(e,i);let{mask:a,threshold:o}=Tt(i,e.width,e.height,n,r);if(!a)return o;let s=Qe(e.width,e.height);return ct(e,s),Ee(i,s,a,0,e.width*e.height),o}let q=Math.fround,Dt=65536,Ot=65534,kt=q(1e-7),[At,jt,Mt,Nt,Pt]=(()=>{let e=[1,q(Math.exp(-1/8)),q(Math.exp(-4/8)),q(Math.exp(-9/8)),q(Math.exp(-2))],t=q(e[0]+q(2*q(q(q(e[1]+e[2])+e[3])+e[4])));return e.map(e=>q(e/t))})(),J=(e,t,n)=>e[(t&1)<<1|n&1],Ft=(e,t)=>t<e?t:e,Y=(e,t)=>e<t?t:e,It=(e,t,n)=>Y(t,Ft(e,n)),Lt=(e,t,n)=>Y(Ft(e,t),Ft(n,Y(e,t))),X=(e,t)=>{let n=q(e-t);return q(n*n)},Rt=/* @__PURE__ */ new Float32Array(1),zt=new Int32Array(Rt.buffer),Bt=2**-125;function Vt(e){let t=e<0?-e:e;return t>=Bt&&t<=34028234663852886e22?e*.5:e===0?e:(Rt[0]=e,zt[0]&2147483647&&(zt[0]-=1<<23),Rt[0])}function Ht(e,t,n){let r=n|0;if(n<0){if(t&1)return e[0];r=0}else if(n>Ot){if(t&2)return e[65535];r=Ot}let i=q(n-r),a=e[r],o=q(e[r+1]-a);return q(a+q(o*i))}let Ut,Wt,Gt,Kt;function qt(){if(!Ut){Ut=new Float32Array(Dt);for(let e=0;e<Dt;e++){let t=e/65535;Ut[e]=t<=.001867?t*17:1.044445*Math.exp(Math.log(t)/2.4)-.044445}}return Ut}function Jt(){if(!Wt){Wt=new Float32Array(Dt);for(let e=0;e<Dt;e++){let t=e/65535;Wt[e]=65535*(t<=.031746?t/17:Math.exp(Math.log((t+.044445)/1.044445)*2.4))}}return Wt}function Yt(){if(!Gt){Gt=new Float32Array(Dt);for(let e=0;e<Dt;e++)Gt[e]=q(e/65535)}return Gt}function Xt(){if(!Kt){Kt=new Float32Array(Dt);for(let e=0;e<Dt;e++)Kt[e]=e}return Kt}let Zt=/* @__PURE__ */ new Float64Array(2);function Qt(e,t,n,r,i,a,o,s,c,l,u){let d=e[n],f=e[r],p=e[i],m=e[a],h=e[o],g=e[s],_=e[c],v=e[l],y=e[u],b=q(q(q(q(q(q(q(q(q(d+f)+p)+m)+h)+g)+_)+v)+y)/9),x=q(q(q(q(q(q(q(q(q(kt+X(d,b))+X(f,b))+X(p,b))+X(m,b))+X(h,b))+X(g,b))+X(_,b))+X(v,b))+X(y,b)),S=q(q(q(q(q(q(q(q(q(kt+X(d,t[n]))+X(f,t[r]))+X(p,t[i]))+X(m,t[a]))+X(h,t[o]))+X(g,t[s]))+X(_,t[c]))+X(v,t[l]))+X(y,t[u])),C=q(x+S);Zt[0]=q(q(q(t[o]*x)+q(h*S))/C),Zt[1]=q(q(x*S)/C)}let Z=(e,t)=>(t&15)*e.cc1;function $t(e,t){let{gam:n,cc1:r,height:i,width:a,data:o,gamTable:s,gamClip:c}=e,l=Z(e,t);n.fill(0,l,l+r);let u=t-10;if(!(u<0||u>=i))for(let e=0,t=u*a,r=l+10;e<a;e++)n[r+e]=Ht(s,c,o[t+e])}function en(e,t){let{gam:n,dh:r,dv:i,cc1:a,rr1:o,cfa:s}=e,c=Z(e,t);if(r.fill(0,c,c+a),i.fill(0,c,c+a),t<2||t>=o-2)return;let l=Z(e,t-2),u=Z(e,t-1),d=Z(e,t+1),f=Z(e,t+2);for(let e=2+(J(s,t,2)&1);e<a-2;e+=2){let t=c+e,a=n[t],o=q(q(.0625*q(q(q(n[u+e-1]+n[u+e+1])+n[d+e-1])+n[d+e+1]))+q(.25*a)),s=q(q(-.25*q(n[t-2]+n[t+2]))+Vt(q(q(n[t-1]+a)+n[t+1]))),p=q(o+Vt(s));s=a>q(1.75*p)?Lt(s,n[t-1],n[t+1]):It(s,0,1),r[t]=q(s-a),s=q(q(-.25*q(n[l+e]+n[f+e]))+Vt(q(q(n[u+e]+a)+n[d+e]))),p=q(o+Vt(s)),s=a>q(1.75*p)?Lt(s,n[u+e],n[d+e]):It(s,0,1),i[t]=q(s-a)}for(let e=2+(J(s,t,3)&1);e<a-2;e+=2){let t=c+e,a=n[t],o=q(q(.25*q(n[t-2]+n[t+2]))-Vt(q(q(n[t-1]+a)+n[t+1]))),s=q(q(.25*q(n[l+e]+n[f+e]))-Vt(q(q(n[u+e]+a)+n[d+e])));r[t]=q(It(o,-1,0)+a),i[t]=q(It(s,-1,0)+a)}}function tn(e,t){let{dh:n,dv:r,lh:i,lv:a,cc1:o,rr1:s}=e,c=Z(e,t);if(i.fill(0,c,c+o),a.fill(0,c,c+o),t<4||t>=s-4)return;let l=Z(e,t-4),u=Z(e,t-3),d=Z(e,t-2),f=Z(e,t-1),p=Z(e,t+1),m=Z(e,t+2),h=Z(e,t+3),g=Z(e,t+4);for(let e=4;e<o-4;e++){let t=c+e;i[t]=q(q(q(q(q(At*n[t])+q(jt*q(n[t-1]+n[t+1])))+q(Mt*q(n[t-2]+n[t+2])))+q(Nt*q(n[t-3]+n[t+3])))+q(Pt*q(n[t-4]+n[t+4]))),a[t]=q(q(q(q(q(At*r[t])+q(jt*q(r[f+e]+r[p+e])))+q(Mt*q(r[d+e]+r[m+e])))+q(Nt*q(r[u+e]+r[h+e])))+q(Pt*q(r[l+e]+r[g+e])))}}function nn(e,t){let{gam:n,dh:r,dv:i,lh:a,lv:o,diff:s,rgb:c,cc1:l,rr1:u,cfa:d}=e,f=Z(e,t);if(s.fill(0),t>=4&&t<u-4){let n=Z(e,t-4),c=Z(e,t-3),u=Z(e,t-2),p=Z(e,t-1),m=Z(e,t+1),h=Z(e,t+2),g=Z(e,t+3),_=Z(e,t+4);for(let e=4+(J(d,t,4)&1);e<l-4;e+=2){let t=f+e;Qt(a,r,t-4,t-3,t-2,t-1,t,t+1,t+2,t+3,t+4);let l=Zt[0],d=Zt[1];Qt(o,i,n+e,c+e,u+e,p+e,t,m+e,h+e,g+e,_+e);let v=Zt[0],y=Zt[1];s[e]=q(q(q(l*y)+q(v*d))/q(d+y))}}let[p,m,h]=c;p.fill(0,f,f+l),m.fill(0,f,f+l),h.fill(0,f,f+l);for(let e=0;e<2;e++){let r=J(d,t,e),i=c[r];for(let t=e;t<l;t+=2){let e=n[f+t];i[f+t]=e,r!==1&&(m[f+t]=q(e+s[t]))}}}function rn(e,t){let{rgb:n,cc1:r,rr1:i,cfa:a}=e;if(t<1||t>=i-1)return;let o=Z(e,t),s=Z(e,t-1),c=Z(e,t+1),l=1+(J(a,t,2)&1),u=J(a,t,l+1),d=n[u],f=n[2-u],p=n[1];for(let e=l;e<r-1;e+=2){let t=o+e;d[t]=q(p[t]+Vt(q(q(q(d[t-1]-p[t-1])+d[t+1])-p[t+1]))),f[t]=q(p[t]+Vt(q(q(q(f[s+e]-p[s+e])+f[c+e])-p[c+e])))}}function an(e,t){let{rgb:n,cc1:r,rr1:i,cfa:a}=e;if(t<1||t>=i-1)return;let o=Z(e,t),s=Z(e,t-1),c=Z(e,t+1),l=1+(J(a,t,1)&1),u=n[2-J(a,t,l)],d=n[1];for(let e=l;e<r-1;e+=2){let t=o+e,n=s+e,r=c+e;u[t]=q(d[t]+q(.25*q(q(q(q(q(q(q(u[n]-d[n])+u[t-1])-d[t-1])+u[t+1])-d[t+1])+u[r])-d[r])))}}function on(e,t,n){let{rgb:r,cc1:i,rr1:a,low:o,middle:s,high:c}=e,{r:l,b:u}=e.median[n],d=(t&1)*i;if(l.fill(0,d,d+i),u.fill(0,d,d+i),t<1||t>=a-1)return;let f=Z(e,t),p=Z(e,t-1),m=Z(e,t+1),h=r[1];for(let e=0;e<3;e+=2){let t=r[e],n=e===0?l:u;for(let e=0;e<i;e++){let n=q(t[p+e]-h[p+e]),r=q(t[f+e]-h[f+e]),i=q(t[m+e]-h[m+e]),a=Ft(n,r),l=Y(n,r);o[e]=Ft(a,i),s[e]=Y(a,Ft(l,i)),c[e]=Y(l,i)}for(let e=1;e<i-1;e++){let t=Y(Y(o[e-1],o[e]),o[e+1]),r=Ft(Ft(c[e-1],c[e]),c[e+1]);n[d+e]=Lt(t,Lt(s[e-1],s[e],s[e+1]),r)}}}function sn(e,t,n){let{rgb:r,cc1:i,cfa:a}=e,{r:o,b:s}=e.median[n],c=Z(e,t),l=(t&1)*i,[u,d,f]=r;for(let e=0;e<2;e++){let n=J(a,t,e);if(n===1)for(let t=e;t<i;t+=2){let e=c+t;u[e]=q(d[e]+o[l+t]),f[e]=q(d[e]+s[l+t])}else{let t=r[2-n],a=n===2?o:s;for(let n=e;n<i;n+=2){let e=c+n,r=l+n;t[e]=q(d[e]+a[r]),d[e]=q(.5*q(q(q(u[e]-o[r])+f[e])-s[r]))}}}}function cn(e,t,n,r,i){let{rgb:a,width:o,height:s,data:c,cfa:l}=e,u=t-10;if(u<0||u>=s)return;let d=Z(e,t)+10,f=u*o;for(let e=0;e<2;e++){let t=J(l,u,e);for(let s=0;s<3;s++){let l=i[s];if(s===t)for(let t=e;t<o;t+=2)l[f+t]=It(c[f+t],0,65535);else{let t=a[s];for(let i=e;i<o;i+=2)l[f+i]=Y(0,Ht(n,r,q(65535*t[d+i])))}}}}function ln(e,t,n){let{width:r,height:i,cfa:a,data:o}=e,s=0,c=0;t<=4?s=t-1:t<=6?(s=3,c=t-4):t<=8&&(s=3,c=t-6);let l=t!==0;l||(s=0),s=Math.max(0,s);let u=i+20,d=r+20,f=()=>new Float32Array(16*d),p={cfa:a,width:r,height:i,data:o,rr1:u,cc1:d,gamTable:l?qt():Yt(),gamClip:l?3:1,gam:f(),dh:f(),dv:f(),lh:f(),lv:f(),diff:new Float32Array(d),rgb:[f(),f(),f()],median:Array.from({length:s},()=>({r:new Float32Array(2*d),b:new Float32Array(2*d)})),low:new Float32Array(d),middle:new Float32Array(d),high:new Float32Array(d)},m=l?Jt():Xt(),h=+!l,g=[n.red,n.green,n.blue],_=12+2*s;for(let e=0;e<u+_;e++){e<u&&$t(p,e),e-2>=0&&e-2<u&&en(p,e-2),e-6>=0&&e-6<u&&tn(p,e-6),e-10>=0&&e-10<u&&nn(p,e-10),e-11>=0&&e-11<u&&rn(p,e-11),e-12>=0&&e-12<u&&an(p,e-12);for(let t=0;t<s;t++){let n=e-13-2*t;n>=0&&n<u&&on(p,n,t);let r=n-1;r>=0&&r<u&&sn(p,r,t)}let t=e-_;t>=0&&cn(p,t,m,h,g)}t>4&&un(a,r,i,g,c)}function un(e,t,n,r,i){let a=t,o=2*t,s=r[1],c=Math.abs;for(let l=0;l<i;l++){for(let i=2;i<n-2;i++){let n=2+(J(e,i,2)&1),l=r[J(e,i,n)];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(s[n+1]-s[n-1])),u=c(q(s[n+a]-s[n-a])),d=q(1/q(q(1+c(q(l[n-2]-l[n])))+r)),f=q(1/q(q(1+c(q(l[n+2]-l[n])))+r)),p=q(1/q(q(1+c(q(l[n-o]-l[n])))+u)),m=q(1/q(q(1+c(q(l[n+o]-l[n])))+u)),h=q(q(q(q(q(s[n-1]-l[n-1])*d)+q(q(s[n+1]-l[n+1])*f))+q(q(s[n-a]-l[n-a])*p))+q(q(s[n+a]-l[n+a])*m));s[n]=Y(0,q(q(l[n]+.5)+q(h/q(q(q(d+f)+p)+m))))}}for(let i=2;i<n-2;i++){let n=2+(J(e,i,3)&1),l=J(e,i,n+1);for(let e=0;e<2;e++){let u=r[e===0?l:2-l];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(u[n+1]-u[n-1])),l=c(q(u[n+a]-u[n-a])),d=q(1/q(q(1+c(q(s[n-2]-s[n])))+r)),f=q(1/q(q(1+c(q(s[n+2]-s[n])))+r)),p=q(1/q(q(1+c(q(s[n-o]-s[n])))+l)),m=q(1/q(q(1+c(q(s[n+o]-s[n])))+l)),h=q(q(q(q(q(s[n-1]-u[n-1])*d)+q(q(s[n+1]-u[n+1])*f))+q(q(s[n-a]-u[n-a])*p))+q(q(s[n+a]-u[n+a])*m));u[n]=Y(0,q(q(s[n]+.5)-q(h/q(q(q(d+f)+p)+m))))}}}for(let i=2;i<n-2;i++){let n=2+(J(e,i,2)&1),l=2-J(e,i,n),u=r[l],d=r[2-l];for(let e=n;e<t-2;e+=2){let n=i*t+e,r=c(q(s[n+1]-s[n-1])),l=c(q(s[n+a]-s[n-a])),f=q(1/q(q(1+c(q(d[n-2]-d[n])))+r)),p=q(1/q(q(1+c(q(d[n+2]-d[n])))+r)),m=q(1/q(q(1+c(q(d[n-o]-d[n])))+l)),h=q(1/q(q(1+c(q(d[n+o]-d[n])))+l)),g=q(q(q(q(q(s[n-1]-u[n-1])*f)+q(q(s[n+1]-u[n+1])*p))+q(q(s[n-a]-u[n-a])*m))+q(q(s[n+a]-u[n+a])*h));u[n]=Y(0,q(q(s[n]+.5)-q(g/q(q(q(f+p)+m)+h))))}}}}let Q=Math.fround,$=Q(1e-5),dn=Q(1e-10),fn=65536;function pn(e,t,n){let r=Q(Q(Q(e[t-3*n]-e[t-n])-e[t+n])+e[t+3*n]),i=Q(3*Q(e[t-2*n]+e[t+2*n])),a=Q(Q(r-i)+Q(6*e[t]));return Q(a*a)}let mn=(e,t,n)=>Q(Q(e*Q(t-n))+n),hn=e=>dn<e?e:dn;function gn(e,t){let{width:n,height:r,cfa:i,data:a}=e,o=(e,t)=>i[(e&1)<<1|t&1],s=Math.ceil(r/176),c=Math.ceil(n/176),l=/* @__PURE__ */ new Float32Array(37636),u=[/* @__PURE__ */ new Float32Array(37636),/* @__PURE__ */ new Float32Array(37636),/* @__PURE__ */ new Float32Array(37636)],d=u[1],f=/* @__PURE__ */ new Float32Array(37636),p=/* @__PURE__ */ new Float32Array(18818),m=p,h=/* @__PURE__ */ new Float32Array(18818),g=/* @__PURE__ */ new Float32Array(18818),_=[/* @__PURE__ */ new Float32Array(186),/* @__PURE__ */ new Float32Array(186),/* @__PURE__ */ new Float32Array(186)],v=/* @__PURE__ */ new Float32Array(188);for(let e=0;e<s;e++)for(let i=0;i<c;i++){let y=e*176,b=Math.min(y+194,r);if(y+9===b-9)continue;let x=i*176,S=Math.min(x+194,n);if(x+9===S-9)continue;let C=Math.min(b-y,194),w=Math.min(S-x,194);for(let e=y;e<b;e++){let t=u[o(e,x)],r=u[o(e,x+1)];for(let i=x,o=(e-y)*194,s=e*n+x;i<S;i++,o++,s++){let e=Q(a[s]/fn),n=e>1?1:e>0?e:0;l[o]=n,t[o]=n,r[o]=n}}for(let e=3;e<Math.min(C-3,5);e++){let t=_[e-3];for(let n=4,r=e*194+n;n<w-4;n++,r++)t[n-4]=pn(l,r,194)}let T=_[0],E=_[1],D=_[2];for(let e=4;e<C-4;e++){for(let t=3,n=e*194+t;t<w-3;t++,n++)v[t-3]=pn(l,n,1);for(let t=4,n=(e+1)*194+t;t<w-4;t++,n++)D[t-4]=pn(l,n,194);for(let t=4,n=e*194+t;t<w-4;t++,n++){let e=hn(Q(Q(T[t-4]+E[t-4])+D[t-4])),r=hn(Q(Q(v[t-4]+v[t-3])+v[t-2]));f[n]=e/Q(e+r)}let t=T;T=E,E=D,D=t}for(let e=2;e<C-2;e++)for(let t=2+(o(e,0)&1),n=e*194+t,r=n>>1;t<w-2;t+=2,n+=2,r++){let e=Q(Q(Q(l[n-194]+l[n+194])+l[n-1])+l[n+1]),t=Q(Q(Q(l[n-194-1]+l[n-194+1])+l[n+194-1])+l[n+194+1]);m[r]=Q(Q(l[n]+Q(.5*e))+Q(.25*t))}for(let e=4;e<C-4;e++)for(let t=4+(o(e,0)&1),n=e*194+t,r=n>>1;t<w-4;t+=2,n+=2,r++){let e=l[n],t=Math.abs(Q(l[n-194]-l[n+194])),i=Math.abs(Q(l[n-1]-l[n+1])),a=Q(Q($+Q(t+Math.abs(Q(e-l[n-388]))))+Q(Math.abs(Q(l[n-194]-l[n-582]))+Math.abs(Q(l[n-388]-l[n-776])))),o=Q(Q($+Q(t+Math.abs(Q(e-l[n+388]))))+Q(Math.abs(Q(l[n+194]-l[n+582]))+Math.abs(Q(l[n+388]-l[n+776])))),s=Q(Q($+Q(i+Math.abs(Q(e-l[n-2]))))+Q(Math.abs(Q(l[n-1]-l[n-3]))+Math.abs(Q(l[n-2]-l[n-4])))),c=Q(Q($+Q(i+Math.abs(Q(e-l[n+2]))))+Q(Math.abs(Q(l[n+1]-l[n+3]))+Math.abs(Q(l[n+2]-l[n+4])))),u=m[r],p=Q(u+u),h=Q($+u),g=Q(Q(l[n-194]*p)/Q(h+m[r-194])),_=Q(Q(l[n+194]*p)/Q(h+m[r+194])),v=Q(Q(l[n-1]*p)/Q(h+m[r-1])),y=Q(Q(l[n+1]*p)/Q(h+m[r+1])),b=Q(Q(Q(o*g)+Q(a*_))/Q(a+o)),x=Q(Q(Q(s*y)+Q(c*v))/Q(c+s)),S=f[n],C=Q(.25*Q(Q(f[n-194-1]+f[n-194+1])+Q(f[n+194-1]+f[n+194+1]))),w=Math.abs(Q(.5-S))<Math.abs(Q(.5-C))?C:S;d[n]=mn(w,x,b)}for(let e=3;e<C-3;e++)for(let t=3,n=e*194+t,r=n>>1;t<w-3;t+=2,n+=2,r++)h[r]=pn(l,n,195),g[r]=pn(l,n,193);for(let e=4;e<C-4;e++)for(let t=4+(o(e,0)&1),n=e*194+t,r=n>>1,i=n-194-1>>1,a=n+194-1>>1;t<w-4;t+=2,n+=2,r++,i++,a++){let e=hn(Q(Q(h[i]+h[r])+h[a+1])),t=hn(Q(Q(g[i+1]+g[r])+g[a]));p[r]=e/Q(e+t)}for(let e=4;e<C-4;e++){let t=4+(o(e,0)&1),n=u[2-o(e,t)];for(let r=t,i=e*194+r,a=i>>1,o=i-194-1>>1,s=i+194-1>>1;r<w-4;r+=2,i+=2,a++,o++,s++){let e=p[a],t=Q(.25*Q(Q(Q(p[o]+p[o+1])+p[s])+p[s+1])),r=Math.abs(Q(.5-e))<Math.abs(Q(.5-t))?t:e,c=d[i],l=n[i-194-1],u=n[i-194+1],f=n[i+194-1],m=n[i+194+1],h=Math.abs(Q(l-m)),g=Math.abs(Q(u-f)),_=Q(Q(Q($+h)+Math.abs(Q(l-n[i-582-3])))+Math.abs(Q(c-d[i-388-2]))),v=Q(Q(Q($+g)+Math.abs(Q(u-n[i-582+3])))+Math.abs(Q(c-d[i-388+2]))),y=Q(Q(Q($+g)+Math.abs(Q(f-n[i+582-3])))+Math.abs(Q(c-d[i+388-2]))),b=Q(Q(Q($+h)+Math.abs(Q(m-n[i+582+3])))+Math.abs(Q(c-d[i+388+2]))),x=Q(l-d[i-194-1]),S=Q(u-d[i-194+1]),C=Q(f-d[i+194-1]),w=Q(m-d[i+194+1]),T=Q(Q(Q(_*w)+Q(b*x))/Q(_+b)),E=Q(Q(Q(v*C)+Q(y*S))/Q(v+y));n[i]=c+mn(r,E,T)}}for(let e=4;e<C-4;e++)for(let t=4+(o(e,1)&1),n=e*194+t;t<w-4;t+=2,n+=2){let e=f[n],t=Q(.25*Q(Q(f[n-194-1]+f[n-194+1])+Q(f[n+194-1]+f[n+194+1]))),r=Math.abs(Q(.5-e))<Math.abs(Q(.5-t))?t:e,i=d[n],a=Q($+Math.abs(Q(i-d[n-388]))),o=Q($+Math.abs(Q(i-d[n+388]))),s=Q($+Math.abs(Q(i-d[n-2]))),c=Q($+Math.abs(Q(i-d[n+2]))),l=d[n-194],p=d[n+194],m=d[n-1],h=d[n+1];for(let e=0;e<=2;e+=2){let t=u[e],d=t[n-194],f=t[n+194],g=t[n-1],_=t[n+1],v=Math.abs(Q(d-f)),y=Math.abs(Q(g-_)),b=Q(Q(a+v)+Math.abs(Q(d-t[n-582]))),x=Q(Q(o+v)+Math.abs(Q(f-t[n+582]))),S=Q(Q(s+y)+Math.abs(Q(g-t[n-3]))),C=Q(Q(c+y)+Math.abs(Q(_-t[n+3]))),w=Q(d-l),T=Q(f-p),E=Q(g-m),D=Q(_-h),O=Q(Q(Q(b*T)+Q(x*w))/Q(b+x)),k=Q(Q(Q(C*E)+Q(S*D))/Q(C+S));t[n]=i+mn(r,k,O)}}let O=y+9,k=b-(s-1,9),A=x+9,j=S-(c-1,9);for(let e=O;e<k;e++)for(let r=A,i=(e-y)*194+r-x,a=e*n+r;r<j;r++,i++,a++){let e=u[0][i]*fn,n=d[i]*fn,r=u[2][i]*fn;t.red[a]=e>0?e:0,t.green[a]=n>0?n:0,t.blue[a]=r>0?r:0}}tt(e,9,t)}function _n(e,t,n){switch(t.method){case`amaze`:case`amaze-vng4`:return se(e,n);case`rcd`:case`rcd-vng4`:return gn(e,n);case`lmmse`:return ln(e,t.lmmseSteps,n);case`vng4`:return ct(e,n)}}function vn(e,t){let n=Qe(e.width,e.height);return o(t.method)?{planes:n,threshold:Et(e,t.method===`amaze-vng4`?se:gn,t.contrast,t.autoThreshold,n)}:(_n(e,t,n),{planes:n})}let yn=[[1,1,1],[1.7320508,-1.7320508,0],[-1,-1,2]],bn=[[1,.8660254,-.5],[1,-.8660254,-.5],[1,0,1]];function xn(e,t,n,r=[1,1,1]){let i=Math.max(...t),a=Math.min(...t),o=65535*a/i,s=i/a/65535,c=n,l=[0,0,0],u=[0,0,0],d=[0,0,0],f=[0,0,0];for(let t=0;t<e.length;t+=4){let n=Math.min(65535,e[t]*r[0]),i=Math.min(65535,e[t+1]*r[1]),a=Math.min(65535,e[t+2]*r[2]);if(n>o||i>o||a>o){l[0]=n,l[1]=i,l[2]=a,u[0]=Math.min(n,o),u[1]=Math.min(i,o),u[2]=Math.min(a,o);let e=0,t=0;for(let n=0;n<3;n++)d[n]=yn[n][0]*l[0]+yn[n][1]*l[1]+yn[n][2]*l[2],f[n]=yn[n][0]*u[0]+yn[n][1]*u[1]+yn[n][2]*u[2],n>0&&(e+=d[n]*d[n],t+=f[n]*f[n]);let r=e>0?Math.sqrt(t/e):0;d[1]*=r,d[2]*=r,n=(bn[0][0]*d[0]+bn[0][1]*d[1]+bn[0][2]*d[2])/3,i=(bn[1][0]*d[0]+bn[1][1]*d[1]+bn[1][2]*d[2])/3,a=(bn[2][0]*d[0]+bn[2][1]*d[1]+bn[2][2]*d[2])/3}e[t]=(c[0]*n+c[1]*i+c[2]*a)*s,e[t+1]=(c[3]*n+c[4]*i+c[5]*a)*s,e[t+2]=(c[6]*n+c[7]*i+c[8]*a)*s,e[t+3]=1}}function Sn(e,t,n,r,i){if(xn(e,t,n,r),i!==1)for(let t=0;t<e.length;t+=4)e[t]*=i,e[t+1]*=i,e[t+2]*=i}function Cn(e,t,n){let r=new Float32Array(e.length*4);for(let i=0,a=0;i<e.length;i++,a+=4)r[a]=e[i],r[a+1]=t[i],r[a+2]=n[i];return r}let wn=(e,t,n)=>e[(t&1)<<1|n&1];function Tn(e,t){let n=0,r=1,i=0;for(let a=0;a<48;a++)i=(n+r)/2,((i/t)**+-e-1)/e-1/i>-1?r=i:n=i;let a=i*(1/e-1),o=/* @__PURE__ */ new Float32Array(65536);for(let n=0;n<65536;n++){let r=n/65536;o[n]=65536*(r<i?r/t:((r+a)/(1+a))**(1/e))}return o}let En=null;function Dn(){return En??=Tn(.45,4.5),En}function On(e,t,n=new Float32Array(e.width*e.height),r=0,i=e.height){let{width:a,colors:o,data:s}=e,c=Dn();for(let e=r;e<i;e++){let r=wn(t,e,0),i=wn(t,e,1);for(let t=0;t<a;t+=2){let l=e*a+t;n[l]=c[s[l*o+r]],t+1<a&&(n[l+1]=c[s[(l+1)*o+i]])}}return n}function kn(e){let{width:t,height:n,colors:r,data:i}=e,a=Dn(),o=new Float32Array(t*n*4);for(let e=0,s=0;e<t*n;e++,s+=4){let t=e*r;o[s]=a[i[t]],o[s+1]=a[i[t+1]],o[s+2]=a[i[t+2]],o[s+3]=1}return o}function An(e,t,n,r,i){let a=8*i,o=65535-25*i,s=[0,0,0,0],c=[0,0,0,0],l=[0,0,0,0],u=[0,0,0,0];for(let i=n;i<r;i+=8){let n=Math.min(i+8,r);for(let r=0;r<t;r+=8){let d=Math.min(r+8,t);l.fill(0),u.fill(0);let f=!0;for(let s=i;s<n&&f;s++)for(let n=r;n<d;n++){let r=e[s*t+n];if(r>o||r<a){f=!1;break}let i=(s&1)<<1|n&1;l[i]+=r,u[i]++}if(f)for(let e=0;e<4;e++)s[e]+=l[e],c[e]+=u[e]}}return{sum:s,count:c}}function jn({sum:e,count:t},n){let r=[0,0,0],i=[];for(let a=0;a<4;a++){if(e[a]<=0)return null;let o=t[a]/e[a],s=wn(n,a>>1,a&1);s===1?i.push(o):r[s]=o}return r[1]=(i[0]+i[1])/2,[r[0],r[1],r[2]]}function Mn(e,t,n,r,i){return jn(An(e,n,0,r,i),t)}function Nn(e,t,n,r,i,a){let o=Math.max(...a),s=t.map(e=>a[e]/o);for(let t=r;t<i;t++){let r=s[(t&1)<<1],i=s[(t&1)<<1|1];for(let a=0,o=t*n;a<n;a+=2,o+=2)e[o]*=r,a+1<n&&(e[o+1]*=i)}}function Pn(e,t){let n=Math.max(...e),r=Math.max(...t),i=i=>t[i]/r/(e[i]/n);return[i(0),i(1),i(2)]}function Fn(e){let{image:t,cfa:n}=e,{width:r,height:i}=t;if(e.binned){let n=kn(t);return Sn(n,e.mul,e.rgbCam,Pn([1,1,1],e.mul),e.gain),{data:n,width:r,height:i}}let a=On(t,n),o=Mn(a,n,r,i,e.unitsPerLevel)??e.mul;Nn(a,n,r,0,i,o);let{planes:s,threshold:c}=vn({width:r,height:i,cfa:n,data:a,clipGain:Math.max(...o)/Math.min(...o)},e.options),l=Cn(s.red,s.green,s.blue);return Sn(l,e.mul,e.rgbCam,Pn(o,e.mul),e.gain),{data:l,width:r,height:i,...c===void 0?{}:{threshold:c}}}onmessage=e=>{let n;try{n={output:Fn(e.data)}}catch(e){n={error:e instanceof Error?e.message:String(e),transient:t(e)}}postMessage(n,{transfer:`output`in n?[n.output.data.buffer]:[]})}})();\n//# sourceMappingURL=decode-worker-B-3Dqrj4.js.map", V = typeof self < "u" && self.Blob && new Blob(["(self.URL || self.webkitURL).revokeObjectURL(self.location.href);", B], { type: "text/javascript;charset=utf-8" });
function ve(e) {
	let t;
	try {
		if (t = V && (self.URL || self.webkitURL).createObjectURL(V), !t) throw "";
		let n = new Worker(t, { name: e?.name });
		return n.addEventListener("error", () => {
			(self.URL || self.webkitURL).revokeObjectURL(t);
		}), n;
	} catch {
		return new Worker("data:text/javascript;charset=utf-8," + encodeURIComponent(B), { name: e?.name });
	}
}
//#endregion
//#region src/demosaic/amaze.ts
var H = Math.fround;
H(1e-5), H(1e-10), H(.14659727707323927), H(.103592713382435), H(.0732036125103057), H(.0365543548389495), H(.5 * H(.07384411893421103)), H(.5 * H(.06207511968171489)), H(.5 * H(.0521818194747806)), H(.5 * H(.03687419286733595)), H(.5 * H(.03099732204057846)), H(.5 * H(.018413194161458882)), H(.13719494435797422), H(.05640252782101291), H(.169917), H(.108947), H(.069855), H(.0287182), H(1.325), H(.175), H(.075), new Int32Array((/* @__PURE__ */ new Float32Array(1)).buffer);
//#endregion
//#region src/demosaic/luminance.ts
var U = Math.fround;
U(327.68), U(.212671), U(.71516), U(.072169), U(1.2599210498948732), U(1.5874010519681996), U(2 / 3);
//#endregion
//#region src/demosaic/dual.ts
var W = Math.fround;
W(.0625 / W(327.68));
//#endregion
//#region src/demosaic/lmmse.ts
var G = Math.fround;
G(1e-7);
var [ye, be, xe, Se, Ce] = (() => {
	let e = [
		1,
		G(Math.exp(-1 / 8)),
		G(Math.exp(-4 / 8)),
		G(Math.exp(-9 / 8)),
		G(Math.exp(-2))
	], t = G(e[0] + G(2 * G(G(G(e[1] + e[2]) + e[3]) + e[4])));
	return e.map((e) => G(e / t));
})();
new Int32Array((/* @__PURE__ */ new Float32Array(1)).buffer);
//#endregion
//#region src/demosaic/rcd.ts
var K = Math.fround;
K(1e-5), K(1e-10);
function q(e, t, n = 256) {
	let r = Math.max(1, Math.min(t, Math.floor(e / n))), i = Math.ceil(e / r / 8) * 8, a = [];
	for (let t = 0; t < e; t += i) a.push({
		start: t,
		end: Math.min(e, t + i)
	});
	return a;
}
//#endregion
//#region src/wb.ts
function we(e) {
	let t = {
		sum: [
			0,
			0,
			0,
			0
		],
		count: [
			0,
			0,
			0,
			0
		]
	};
	for (let n of e) for (let e = 0; e < 4; e++) t.sum[e] += n.sum[e], t.count[e] += n.count[e];
	return t;
}
function Te({ sum: t, count: n }, r) {
	let i = [
		0,
		0,
		0
	], a = [];
	for (let o = 0; o < 4; o++) {
		if (t[o] <= 0) return null;
		let s = n[o] / t[o], c = e(r, o >> 1, o & 1);
		c === 1 ? a.push(s) : i[c] = s;
	}
	return i[1] = (a[0] + a[1]) / 2, [
		i[0],
		i[1],
		i[2]
	];
}
//#endregion
//#region src/job.ts
function Ee(e, t) {
	let n = Math.max(...e), r = Math.max(...t), i = (i) => t[i] / r / (e[i] / n);
	return [
		i(0),
		i(1),
		i(2)
	];
}
//#endregion
//#region src/pool.ts
function J() {
	return new DOMException("The decode was no longer needed.", "AbortError");
}
var Y = (e) => new Float32Array(new SharedArrayBuffer(e * 4)), De = (e) => ({
	red: Y(e),
	green: Y(e),
	blue: Y(e)
});
function X(e, t) {
	if (e.op === "error") throw e.transient ? d(e.error) : Error(e.error);
	if (e.op !== t) throw Error(`a demosaic worker answered ${e.op} where ${t} was asked`);
	return e;
}
function Oe(e, t) {
	return t > 1 && q(e, t).length > 1 && typeof SharedArrayBuffer < "u";
}
async function ke(e, t, n, r) {
	if (r.aborted) throw J();
	let { width: i, height: a } = e.image, o = q(a, t), s = [], c = () => {
		for (let e of s.splice(0)) e.end();
	}, l = () => {}, u = new Promise((e, t) => {
		l = () => {
			c(), t(J());
		}, r.addEventListener("abort", l, { once: !0 });
	});
	u.catch(() => {});
	let d = (e) => Promise.race([e, u]), f = (e, t) => d(Promise.all(o.map(async (n, r) => X(await s[r].request(e(n)), t))));
	try {
		for (let e = 0; e < o.length; e++) s.push(n());
		let t = s[0], { data: r } = X(await d(t.request({
			op: "share",
			data: e.image.data
		}, [e.image.data.buffer])), "shared"), c = i * a, l = {
			image: {
				...e.image,
				data: r
			},
			cfa: e.cfa,
			unitsPerLevel: e.unitsPerLevel,
			options: e.options,
			samples: Y(c),
			planes: De(c),
			luminance: P(e.options.method) ? Y(c) : null,
			mask: P(e.options.method) ? Y(c) : null,
			clipGain: 1
		};
		await f(() => ({
			op: "init",
			frame: l
		}), "done");
		let u = Te(we((await f((e) => ({
			op: "samples",
			band: e
		}), "sums")).map((e) => e.sums)), e.cfa) ?? e.mul;
		await f((e) => ({
			op: "scale",
			band: e,
			mul: u
		}), "done"), await f((e) => ({
			op: "demosaic",
			band: e
		}), "done");
		let p, { contrast: m, autoThreshold: h } = e.options;
		if (P(e.options.method) && (m !== 0 || h)) {
			await f((e) => ({
				op: "luminance",
				band: e
			}), "done");
			let e = Math.fround(m / 100), n = X(await d(t.request({
				op: "threshold",
				threshold: e,
				auto: h
			})), "threshold").threshold;
			if (p = Math.fround(n * 100), await f((e) => ({
				op: "contrast",
				band: e,
				threshold: n
			}), "done"), n !== 0) {
				X(await d(t.request({ op: "edges" })), "done"), await f((e) => ({
					op: "blurRows",
					band: e
				}), "done");
				let e = Ae(i, o.length);
				await d(Promise.all(e.map(async (e, t) => X(await s[t].request({
					op: "blurColumns",
					columns: e
				}), "done"))));
			}
			await f((e) => ({
				op: "blend",
				band: e
			}), "done");
		} else P(e.options.method) && (p = 0);
		let g = {
			mul: e.mul,
			rgbCam: e.rgbCam,
			gains: Ee(u, e.mul),
			gain: e.gain
		};
		return {
			data: X(await d(t.request({
				op: "finish",
				finish: g
			})), "finished").data,
			width: i,
			height: a,
			...p === void 0 ? {} : { threshold: p }
		};
	} finally {
		r.removeEventListener("abort", l), c();
	}
}
function Ae(e, t) {
	let n = Math.ceil(e / t / 8) * 8, r = [];
	for (let t = 0; t < e; t += n) r.push({
		start: t,
		end: Math.min(e, t + n)
	});
	return r;
}
function je(e) {
	let t = null, n = null;
	return e.onmessage = ({ data: e }) => t?.(e), e.onerror = (e) => n?.(d(e.message || "a demosaic worker failed")), {
		request: (r, i = []) => new Promise((a, o) => {
			t = a, n = o, e.postMessage(r, i);
		}),
		end: () => e.terminate()
	};
}
//#endregion
//#region src/runtime.ts
function Z(e) {
	return Math.max(1, Math.min(8, e - 2));
}
function Q(e, t) {
	try {
		return e();
	} catch (e) {
		throw d(`${t} didn't start: ${e instanceof Error ? e.message : String(e)}`);
	}
}
function Me(e, t) {
	let n;
	try {
		n = Q(() => new ve({ name: "demosaic" }), "the demosaic worker");
	} catch (e) {
		return Promise.reject(e);
	}
	return new Promise((r, i) => {
		let a = () => {
			t.removeEventListener("abort", o), n.terminate();
		}, o = () => {
			a(), i(new DOMException("The decode was no longer needed.", "AbortError"));
		};
		t.addEventListener("abort", o, { once: !0 }), n.onmessage = ({ data: e }) => {
			a(), "output" in e ? r(e.output) : i(e.transient ? d(e.error) : Error(e.error));
		}, n.onerror = (e) => {
			a(), i(d(e.message || "the demosaic worker failed"));
		}, n.postMessage(e, [e.image.data.buffer]);
	});
}
var Ne = () => je(Q(() => new _e({ name: "demosaic band" }), "a demosaic worker"));
function Pe(e, t, n) {
	let r = typeof navigator < "u" && navigator.hardwareConcurrency || 4, i = n ? 2 : Z(r);
	return e.binned || !Oe(e.image.height, i) ? Me(e, t) : ke(e, i, Ne, t);
}
var Fe = (e) => ({
	libraw: () => new te(e.assetUrl("dist/libraw/worker.js")),
	run: Pe
}), Ie = 400;
function $(e) {
	return `1.0.1+${e}`;
}
function Le(e, t = Fe(e)) {
	e.registerSettings({
		title: "Demosaic",
		fields: ge,
		keywords: [
			"demosaic",
			"debayer",
			"AMaZE",
			"RCD",
			"LMMSE",
			"VNG4",
			"dual demosaic",
			"RAW"
		]
	});
	let n = () => {
		let n = I((t, n) => e.settings.get(t, n));
		e.library.registerDecoder(pe(n, $(L(n)), t));
	};
	n();
	let r;
	e.settings.onChange(() => {
		clearTimeout(r), r = setTimeout(n, 400);
	}), S(e, `${me}/${T}`);
}
//#endregion
export { Ie as REREGISTER_DELAY_MS, Le as activate, $ as decoderVersion };

//# sourceMappingURL=index.js.map