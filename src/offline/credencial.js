import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';

// Acesso offline: guarda só um hash derivado da senha (nunca a senha) no armazenamento seguro do aparelho.
const ITERACOES = 1000;

const chaveDoUsuario = (usuario) =>
  `offline_cred_${String(usuario).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_')}`;

async function derivar(senha, sal) {
  let hash = `${sal}${senha}`;
  for (let i = 0; i < ITERACOES; i += 1) {
    hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${hash}${sal}`);
  }
  return hash;
}

export async function salvarCredencialOffline(usuario, senha, { token, user }) {
  const sal = Crypto.randomUUID();
  const hash = await derivar(senha, sal);
  await SecureStore.setItemAsync(chaveDoUsuario(usuario), JSON.stringify({ sal, hash, token, user }));
}

// Retorna { token, user } se usuário/senha conferem com o último login online neste aparelho.
export async function verificarCredencialOffline(usuario, senha) {
  const bruto = await SecureStore.getItemAsync(chaveDoUsuario(usuario));
  if (!bruto) return null;
  const registro = JSON.parse(bruto);
  const hash = await derivar(senha, registro.sal);
  return hash === registro.hash ? { token: registro.token, user: registro.user } : null;
}
