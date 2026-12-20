// Render only after an explicit sign-out, cancelled sign-in or connection error.
(() => {
  function html({error=''}={}){
    return `<main class="session-end" style="width:min(92%,440px);margin:16vh auto;padding:24px">
      <div class="brand"><i class="leaf" aria-hidden="true"></i>Clearleaf</div>
      <h1 style="font-size:24px;line-height:1.3">${error?'Chart unavailable':'You’re signed out'}</h1>
      <p role="${error?'alert':'status'}">${error?Views.e(error):'Your chart has been closed on this device.'}</p>
      <button type="button" class="primary" data-a="connect">Sign in with SMART</button>
    </main>`;
  }
  globalThis.Welcome=Object.freeze({html});
})();
