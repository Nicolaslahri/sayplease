// Runs in the page itself: passkeys go to SayPlease first, and to the browser's own way when SayPlease has none. Sees no password. What SayPlease answers is what any passkey gives a page.
(() => {
  const C = window.CredentialsContainer?.prototype, P = window.PublicKeyCredential; if (!C || !P || !window.isSecureContext) return;
  const get = C.get, create = C.create, wait = new Map(); let n = 0;
  const b64 = (b) => { let s = ""; for (const x of b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const buf = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
  window.addEventListener("message", (e) => { const m = e.data; if (e.source !== window || !m || m.sayplease !== "back") return; const f = wait.get(m.id); if (f) { wait.delete(m.id); f(m); } });
  const ask = (d, signal) => new Promise((ok, no) => {
    const id = ++n; const t = setTimeout(() => { wait.delete(id); ok({ none: true }); }, 195000);
    wait.set(id, (m) => { clearTimeout(t); ok(m); });
    signal?.addEventListener("abort", () => { if (wait.delete(id)) { clearTimeout(t); no(signal.reason ?? new DOMException("Aborted", "AbortError")); } }, { once: true });
    window.postMessage({ sayplease: "ask", id, ...d }, location.origin);
  });
  const own = (o, d) => { for (const [k, v] of Object.entries(d)) Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true }); return o; };
  const cred = (r, kind, ext) => {
    const res = kind === "get"
      ? own(Object.create(AuthenticatorAssertionResponse.prototype), { clientDataJSON: buf(r.client), authenticatorData: buf(r.auth), signature: buf(r.sig), userHandle: r.user ? buf(r.user) : null })
      : own(Object.create(AuthenticatorAttestationResponse.prototype), { clientDataJSON: buf(r.client), attestationObject: buf(r.attestation), getAuthenticatorData: () => buf(r.auth), getPublicKey: () => buf(r.public), getPublicKeyAlgorithm: () => r.alg, getTransports: () => ["internal", "hybrid"] });
    const out = ext?.credProps && kind === "create" ? { credProps: { rk: true } } : {};
    const j = kind === "get" ? { clientDataJSON: r.client, authenticatorData: r.auth, signature: r.sig, userHandle: r.user || undefined }
      : { clientDataJSON: r.client, attestationObject: r.attestation, authenticatorData: r.auth, publicKey: r.public, publicKeyAlgorithm: r.alg, transports: ["internal", "hybrid"] };
    return own(Object.create(P.prototype), { id: r.id, rawId: buf(r.id), type: "public-key", authenticatorAttachment: "platform", response: res, getClientExtensionResults: () => out,
      toJSON: () => ({ id: r.id, rawId: r.id, type: "public-key", authenticatorAttachment: "platform", clientExtensionResults: out, response: j }) });
  };
  const denied = () => new DOMException("The operation either timed out or was not allowed.", "NotAllowedError");
  own(C, {
    get: async function (o) {
      const k = o?.publicKey; if (!k || o.mediation === "conditional" || o.mediation === "silent") return get.call(this, o);
      const m = await ask({ do: "pk_get", rp: k.rpId || "", challenge: b64(k.challenge), allow: (k.allowCredentials || []).map((c) => b64(c.id)) }, o.signal);
      if (m.no) throw denied(); return m.ok ? cred(m.ok, "get", k.extensions) : get.call(this, o);
    },
    create: async function (o) {
      const k = o?.publicKey; if (!k || o.mediation === "conditional" || k.authenticatorSelection?.authenticatorAttachment === "cross-platform") return create.call(this, o);
      const m = await ask({ do: "pk_make", rp: k.rp?.id || "", rp_name: k.rp?.name || "", challenge: b64(k.challenge), user: { id: b64(k.user.id), name: k.user.name, displayName: k.user.displayName }, algs: (k.pubKeyCredParams || []).map((p) => p.alg), exclude: (k.excludeCredentials || []).map((c) => b64(c.id)) }, o.signal);
      if (m.no === "known") throw new DOMException("The authenticator was previously registered.", "InvalidStateError");
      if (m.no) throw denied(); return m.ok ? cred(m.ok, "create", k.extensions) : create.call(this, o);
    },
  });
  // Linux has no passkeys of its own, so pages hide the button. With SayPlease there is a place for them.
  const can = P.isUserVerifyingPlatformAuthenticatorAvailable?.bind(P);
  if (can) P.isUserVerifyingPlatformAuthenticatorAvailable = async () => (await can()) || !!(await ask({ do: "pk_state" })).ok;
})();
