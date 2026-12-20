'use strict';
// The full viewing link carries a random per-recording key in its URL fragment.
// Only ciphertext is stored on Pages. No cookies, account login or analytics.
(async () => {
  const status = document.getElementById('status');
  const player = document.querySelector('video');
  const save = document.getElementById('save');
  const fragment = location.hash.slice(1);
  if (!/^[\w-]{43}$/.test(fragment)) {
    status.textContent = 'This link is incomplete. Open the original video link from the email, including everything after the #.';
    return;
  }
  if (!window.crypto?.subtle) {
    status.textContent = 'Open the full HTTPS link in a current web browser to watch this video.';
    return;
  }
  try {
    status.textContent = 'Loading the captioned recording (27 MB)…';
    const raw = Uint8Array.from(atob(fragment.replace(/-/g, '+').replace(/_/g, '/') + '='), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const res = await fetch('./recording.bin', {credentials:'omit', referrerPolicy:'no-referrer'});
    if (!res.ok) throw Error();
    const data = new Uint8Array(await res.arrayBuffer());
    const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:data.subarray(0,12)}, key, data.subarray(12));
    const video = URL.createObjectURL(new Blob([bytes], {type:'video/mp4'}));
    player.addEventListener('error', () => {
      status.hidden = false;
      status.textContent = 'This browser could not play the recording. Use Download MP4 below.';
    });
    save.href = video;
    player.src = video;
    player.hidden = save.hidden = false;
    status.hidden = true;
  } catch {
    status.textContent = 'The recording could not be opened. Check your connection and try the complete link from the email again.';
  }
})();
