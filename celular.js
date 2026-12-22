// `npm run celular`: abre o app na rede de casa, com HTTPS e senha.
// HTTPS é obrigatório para instalar o app, revisar offline e usar o microfone no celular. Como o endereço é
// local, o certificado vem de uma autoridade criada aqui, limitada a redes privadas: só vale para o seu aparelho.
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIR = join(ROOT, 'data', 'tls');
const f = (name) => join(DIR, name);
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

const ips = Object.entries(networkInterfaces())
  .filter(([name]) => !/^(docker|br-|veth|virbr|lo)/.test(name))
  .flatMap(([, list]) => list).filter((i) => i.family === 'IPv4' && !i.internal && PRIVATE.test(i.address))
  .map((i) => i.address);
if (!ips.length) { console.error('\n  Não achei uma rede local. O computador está no Wi-Fi?\n'); process.exit(1); }

// ---------- senha ----------
if (!process.env.APP_PASSWORD) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // sem letras que se confundem
  const block = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join('');
  const senha = `${block()}-${block()}-${block()}`;
  const env = join(ROOT, '.env');
  const old = existsSync(env) ? readFileSync(env, 'utf8') : '';
  appendFileSync(env, `${old && !old.endsWith('\n') ? '\n' : ''}APP_PASSWORD=${senha}\n`, { mode: 0o600 });
  chmodSync(env, 0o600);
  process.env.APP_PASSWORD = senha;
  console.log(`\n  🔑  Senha criada e guardada no .env: ${senha}`);
}

// ---------- certificado ----------
const openssl = (...args) => {
  try { return execFileSync('openssl', args, { cwd: DIR, stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) {
    console.error(`\n  Falha ao criar o certificado (o openssl está instalado?)\n  ${e.stderr || e.message}`);
    process.exit(1);
  }
};
mkdirSync(DIR, { recursive: true, mode: 0o700 });
if (!existsSync(f('ca.crt'))) {
  writeFileSync(f('ca.cnf'), `[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=Italiano 500 (rede local)
[ext]
basicConstraints=critical,CA:TRUE,pathlen:0
keyUsage=critical,keyCertSign
subjectKeyIdentifier=hash
nameConstraints=critical,@nomes
[nomes]
permitted;DNS.0=localhost
permitted;IP.0=10.0.0.0/255.0.0.0
permitted;IP.1=172.16.0.0/255.240.0.0
permitted;IP.2=192.168.0.0/255.255.0.0
permitted;IP.3=100.64.0.0/255.192.0.0
permitted;IP.4=127.0.0.0/255.0.0.0
`);
  openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '3650',
    '-config', 'ca.cnf', '-keyout', 'ca.key', '-out', 'ca.crt');
  chmodSync(f('ca.key'), 0o600);
}
const san = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)].join(',');
const fresh = existsSync(f('server.crt')) && existsSync(f('san.txt')) && readFileSync(f('san.txt'), 'utf8') === san
  && Date.parse(openssl('x509', '-in', 'server.crt', '-noout', '-enddate').split('=')[1]) > Date.now() + 30 * 864e5;
if (!fresh) { // 1ª vez, o IP mudou ou está perto de vencer. A autoridade continua a mesma: nada a refazer no celular
  writeFileSync(f('server.ext'), `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=${san}\n`);
  openssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=Italiano 500',
    '-keyout', 'server.key', '-out', 'server.csr');
  openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '800',
    '-extfile', 'server.ext', '-out', 'server.crt');
  chmodSync(f('server.key'), 0o600);
  writeFileSync(f('san.txt'), san);
}

Object.assign(process.env, { HTTPS_CERT: f('server.crt'), HTTPS_KEY: f('server.key'), HTTPS_CA: f('ca.crt') });
await import('./server.js');
const port = process.env.HTTPS_PORT || 5443;
console.log(`  📱  No celular, no mesmo Wi-Fi:
${ips.map((ip) => `        https://${ip}:${port}`).join('\n')}

  Na 1ª vez, o celular avisa que não conhece o certificado. Para instalar o app e revisar offline:
    1. Baixe https://${ips[0]}:${port}/italiano-ca.crt e aceite o aviso.
    2. Android: Configurações → Segurança → Instalar certificado → Certificado de CA.
       iPhone: instale o perfil em Ajustes e ative em Geral → Sobre → Certificados Confiáveis.
    3. Abra o endereço acima de novo, digite a senha e use "Adicionar à tela inicial".
`);
