// sign-in for the splattershot servers: what splattershot-login does for the pc build, over cobalt
const $ = (q) => document.querySelector(q);

const api = (...a) => Promise.race([ask(...a), new Promise((_, no) => setTimeout(no, 30000, new Error('The server does not answer. Try again later.')))]);
async function ask(server, path, body) {
  const r = await window.cb_fetch(server + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const type = r.headers.get('content-type') ?? '';
  const out = type.includes('json') ? await r.json().catch(() => ({})) : new Uint8Array(await r.arrayBuffer());
  if (!r.ok) throw Object.assign(new Error(out.error || `The server answered ${r.status}.`), { status: r.status });
  return out;
}

const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
function deviceId() {
  const id = localStorage.getItem('sc-device') || hex(crypto.getRandomValues(new Uint8Array(32)));
  localStorage.setItem('sc-device', id);
  return id;
}
const token = (server, credential) => api(server, '/api/token', { credential, device: deviceId(), build: 'web' });

function askLogin(server) {
  const d = $('#login'), f = $('#loginForm'), err = $('#login-err');
  err.textContent = '';
  $('#signup').href = server + '/inscription';
  d.returnValue = '';
  d.showModal();
  return new Promise((done, cancel) => {
    d.onclose = () => cancel(new Error(''));
    f.onsubmit = async (e) => {
      e.preventDefault();
      err.textContent = '';
      $('#login-go').disabled = true;
      try {
        const { credential } = await api(server, '/api/login', { username: f.username.value, password: f.password.value });
        const t = await token(server, credential);
        localStorage.setItem('sc-credential', credential);
        f.password.value = '';
        d.onclose = null;
        d.close();
        done(t);
      } catch (x) { err.textContent = x.message; }
      $('#login-go').disabled = false;
    };
    $('#login-cancel').onclick = () => d.close();
  });
}

// returns the engine's env and the files it reads them from; throws '' when the player cancels
export async function signIn(server) {
  if (!window.CobaltIframe) throw new Error('Online play needs cobalt.js, which did not load. Reload the page.');
  const u = new URL(server);
  const wisp = `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/wisp/`;
  Object.assign(window.CobaltIframe, { wispUrl: wisp, wispUrls: [wisp] });
  const saved = localStorage.getItem('sc-credential');
  let t;
  if (saved) {
    t = await token(server, saved).catch((e) => {
      if (e.status !== 401) throw e;
      localStorage.removeItem('sc-credential');
    });
  }
  t ??= await askLogin(server);
  const env = {
    SPLATTERSHOT_SERVER_IP: u.hostname, SPLATTERSHOT_SERVER_HOST: u.hostname, SPLATTERSHOT_SERVER_PORT: u.port || '443',
    SPLATTERSHOT_NATCHECK: 'local', SPLATTERSHOT_ACCOUNT_FILE: '/online/account.txt', SPLATTERSHOT_BCAT_DIR: '/online/bcat',
    SPLATTERSHOT_PUBLIC_IP: t.virtual_ip, SPLATTERSHOT_VIRTUAL_IP: t.virtual_ip,
    SPLATTERSHOT_RELAY: t.relay, SPLATTERSHOT_RELAY_TOKEN: t.relay_token,
  };
  const files = { 'account.txt': new TextEncoder().encode(t.account_file) };
  const { files: bcat = {} } = await api(server, '/api/bcat');
  for (const name of Object.keys(bcat)) {
    if (!/^\w[\w-]*\/\w[\w.-]*$/.test(name)) continue;
    const body = await api(server, '/bcat/' + name);
    files['bcat/' + name] = body instanceof Uint8Array ? body : new TextEncoder().encode(JSON.stringify(body));
  }
  return { env, files };
}

export function writeFiles(FS, files) {
  for (const [name, bytes] of Object.entries(files)) {
    let dir = '/online';
    for (const part of name.split('/')) {
      try { FS.mkdir(dir); } catch {}
      dir += '/' + part;
    }
    FS.writeFile(dir, bytes);
  }
}
