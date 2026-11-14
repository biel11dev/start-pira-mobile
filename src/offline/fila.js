import * as Crypto from 'expo-crypto';
import { lerLista, salvarLista } from './armazenamento';
import { estaOnline, definirOnline } from './conexao';

const CHAVE_FILA = 'offline:fila';
const CHAVE_FALHAS = 'offline:falhas';
const MAX_TENTATIVAS_SERVIDOR = 3;

let cliente = null;
let fila = [];
let falhas = [];
let carregado = null;
let sincronizando = false;
let precisaLogin = false;
const ouvintes = new Set();

// O cliente HTTP é registrado pelo api.js (evita import circular).
export const registrarCliente = (c) => {
  cliente = c;
};

export const novaChaveIdempotencia = () => Crypto.randomUUID();

const estado = () => ({ pendentes: fila.length, falhas: falhas.length, sincronizando, precisaLogin });
const notificar = () => ouvintes.forEach((fn) => fn(estado()));

function garantirCarregado() {
  if (!carregado) {
    carregado = (async () => {
      fila = await lerLista(CHAVE_FILA);
      falhas = await lerLista(CHAVE_FALHAS);
    })();
  }
  return carregado;
}

const persistir = async () => {
  await salvarLista(CHAVE_FILA, fila);
  await salvarLista(CHAVE_FALHAS, falhas);
};

export function observarFila(fn) {
  ouvintes.add(fn);
  garantirCarregado().then(() => fn(estado()));
  return () => ouvintes.delete(fn);
}

export async function enfileirar({ metodo, url, params, dados, chave, tempId }) {
  await garantirCarregado();
  fila.push({ chave, metodo, url, params, dados, tempId, criadoEm: Date.now(), tentativas: 0 });
  await persistir();
  notificar();
}

// Registro criado offline recebe id provisório (negativo); ao sincronizar, troca pelo id real nas pendências seguintes.
function substituirIdProvisorio(tempId, idReal) {
  const de = String(tempId);
  const para = String(idReal);
  fila.forEach((item) => {
    item.url = String(item.url).split(de).join(para);
    if (item.dados) item.dados = JSON.parse(JSON.stringify(item.dados).split(de).join(para));
  });
}

// Envia as pendências em ordem. Sem rede: para e tenta depois. Erro definitivo do servidor: vai para "falhas".
export async function sincronizarFila() {
  await garantirCarregado();
  if (sincronizando || !fila.length || !cliente || !estaOnline()) return;

  sincronizando = true;
  precisaLogin = false;
  notificar();
  try {
    while (fila.length) {
      const item = fila[0];
      try {
        const resposta = await cliente.request({
          method: item.metodo,
          url: item.url,
          params: item.params,
          data: item.dados,
          headers: { 'X-Idempotency-Key': item.chave },
          __doFila: true,
        });
        if (item.tempId != null && resposta.data?.id != null) substituirIdProvisorio(item.tempId, resposta.data.id);
        fila.shift();
      } catch (erro) {
        if (!erro.response) {
          definirOnline(false);
          break;
        }
        const status = erro.response.status;
        if (status === 401) {
          precisaLogin = true;
          break;
        }
        item.tentativas = (item.tentativas || 0) + 1;
        if (status >= 500 && item.tentativas < MAX_TENTATIVAS_SERVIDOR) break;
        falhas.push({
          ...item,
          status,
          erro: erro.response.data?.error || erro.message,
          falhouEm: Date.now(),
        });
        fila.shift();
      }
      await persistir();
      notificar();
    }
  } finally {
    sincronizando = false;
    await persistir();
    notificar();
  }
}

export async function reenviarFalhas() {
  await garantirCarregado();
  fila.push(...falhas.map(({ status, erro, falhouEm, ...item }) => ({ ...item, tentativas: 0 })));
  falhas = [];
  await persistir();
  notificar();
  return sincronizarFila();
}

export async function descartarFalhas() {
  await garantirCarregado();
  falhas = [];
  await persistir();
  notificar();
}

export async function listarFalhas() {
  await garantirCarregado();
  return [...falhas];
}
