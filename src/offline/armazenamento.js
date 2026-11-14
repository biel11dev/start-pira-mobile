import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIXO = 'offline:cache:';
const INDICE = 'offline:cache-indice';
const MAX_ENTRADAS = 200;
const MAX_TAMANHO = 1500000; // caracteres por resposta

// Operações de escrita em sequência para não perder atualizações do índice/cache.
let cadeia = Promise.resolve();
const serializar = (fn) => {
  const p = cadeia.catch(() => {}).then(fn);
  cadeia = p;
  return p;
};

export function chaveDe(caminho, params, consulta) {
  const ordenados =
    params && Object.keys(params).length
      ? JSON.stringify(Object.keys(params).sort().reduce((acc, k) => ({ ...acc, [k]: params[k] }), {}))
      : '';
  const partes = [consulta, ordenados].filter(Boolean).join('|');
  return `${PREFIXO}${caminho}${partes ? `?${partes}` : ''}`;
}

export async function lerCache(chave) {
  try {
    const bruto = await AsyncStorage.getItem(chave);
    return bruto == null ? undefined : JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

export function salvarCache(chave, dados) {
  return serializar(async () => {
    const bruto = JSON.stringify(dados);
    if (bruto === undefined || bruto.length > MAX_TAMANHO) return;
    await AsyncStorage.setItem(chave, bruto);
    let indice = JSON.parse((await AsyncStorage.getItem(INDICE)) || '[]');
    indice = indice.filter((k) => k !== chave);
    indice.push(chave);
    const excedente = indice.splice(0, Math.max(0, indice.length - MAX_ENTRADAS));
    if (excedente.length) await AsyncStorage.multiRemove(excedente);
    await AsyncStorage.setItem(INDICE, JSON.stringify(indice));
  }).catch(() => {});
}

// Aplica uma alteração local (otimista) numa resposta já guardada.
export function modificarCache(chave, fn) {
  return serializar(async () => {
    const atual = await lerCache(chave);
    if (atual === undefined) return;
    const novo = fn(atual);
    if (novo !== undefined) await AsyncStorage.setItem(chave, JSON.stringify(novo));
  }).catch(() => {});
}

// Todas as variações (com parâmetros) guardadas para um caminho.
export async function chavesDaRota(caminho) {
  try {
    const indice = JSON.parse((await AsyncStorage.getItem(INDICE)) || '[]');
    const base = PREFIXO + caminho;
    return indice.filter((k) => k === base || k.startsWith(`${base}?`));
  } catch {
    return [];
  }
}

export async function lerLista(chave) {
  try {
    const bruto = await AsyncStorage.getItem(chave);
    return bruto ? JSON.parse(bruto) : [];
  } catch {
    return [];
  }
}

export function salvarLista(chave, lista) {
  return AsyncStorage.setItem(chave, JSON.stringify(lista));
}
