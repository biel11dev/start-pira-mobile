import axios, { AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from '../config/environment';
import { normalizarCorpo } from '../utils/normalizarEntrada';
import { estaOnline, definirOnline } from '../offline/conexao';
import { chaveDe, lerCache, salvarCache } from '../offline/armazenamento';
import { aplicarEfeitoLocal } from '../offline/efeitosLocais';
import { enfileirar, novaChaveIdempotencia, registrarCliente } from '../offline/fila';

// Leituras que nunca vão para o cache (dependem do servidor em tempo real).
const NAO_CACHEAR = /^\/api\/(point|ponto-auto|health|login|logout|validate-token)(\/|$)/;
// Gravações que exigem o servidor na hora (senhas, pagamentos, validações) e por isso não entram na fila.
const NAO_ENFILEIRAR =
  /^\/api\/(login|logout|register|forgot-password|reset-password|validate-token|verify-password|verify-vale-password|point|ponto-auto|pdv-cupons\/validar|estoque_prod\/montante)(\/|$)/;

const caminhoDe = (config) => String(config.url || '').replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
const consultaDe = (config) => String(config.url || '').split('?')[1] || '';
const metodoDe = (config) => String(config.method || 'get').toLowerCase();
const chaveCacheDe = (config) => chaveDe(caminhoDe(config), config.params, consultaDe(config));

const contemSegredo = (valor) =>
  !!valor &&
  typeof valor === 'object' &&
  Object.keys(valor).some((k) => /pass|senha|token/i.test(k) || contemSegredo(valor[k]));

function enfileiravel(config) {
  const caminho = caminhoDe(config);
  if (!caminho.startsWith('/api/') || NAO_ENFILEIRAR.test(caminho)) return false;
  const corpo = config.__corpoOriginal;
  if (corpo !== undefined && (corpo === null || typeof corpo !== 'object' || contemSegredo(corpo))) return false;
  return true;
}

const adaptadorSemRede = (config) => Promise.reject(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config));

const respostaOffline = (config, dados, status = 200) => ({
  data: dados,
  status,
  statusText: 'OK (offline)',
  headers: {},
  config,
  request: {},
  offline: true,
});

// Criar instância do axios
const api = axios.create({
  baseURL: API_URL,
  timeout: 30000, // Aumentado para 30 segundos
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-Client': 'mobile-app', // Identifica a origem para a auditoria (dispositivo)
  },
});

// Interceptor para adicionar token nas requisições
api.interceptors.request.use(
  async (config) => {
    config.data = normalizarCorpo(config.method, config.url, config.data);
    config.__corpoOriginal = config.data;
    console.log('🌐 [API] Requisição:', {
      method: config.method?.toUpperCase(),
      url: config.baseURL + config.url,
      data: config.data,
    });
    const token = await AsyncStorage.getItem('userToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      console.log('🔑 [API] Token adicionado');
    }
    if (config.__doFila) return config;

    // Chave única por gravação: se for reenviada, a API não executa duas vezes.
    if (metodoDe(config) !== 'get') {
      config.__chave = novaChaveIdempotencia();
      config.headers['X-Idempotency-Key'] = config.__chave;
    }
    // Sem conexão: falha na hora (sem esperar timeout); o interceptor de erro usa o cache ou a fila. O login sempre tenta a rede.
    if (!estaOnline() && caminhoDe(config) !== '/api/login') config.adapter = adaptadorSemRede;
    return config;
  },
  (error) => {
    console.error('❌ [API] Erro na requisição:', error);
    return Promise.reject(error);
  }
);

// Interceptor para tratar respostas e erros
api.interceptors.response.use(
  (response) => {
    console.log('✅ [API] Resposta recebida:', {
      status: response.status,
      url: response.config.url,
    });
    const config = response.config || {};
    if (!response.offline) {
      definirOnline(true);
      const caminho = caminhoDe(config);
      if (metodoDe(config) === 'get' && caminho.startsWith('/api/') && !NAO_CACHEAR.test(caminho)) {
        salvarCache(chaveCacheDe(config), response.data);
      }
    }
    return response;
  },
  async (error) => {
    console.error('❌ [API] Erro na resposta:', {
      status: error.response?.status,
      statusText: error.response?.statusText,
      data: error.response?.data,
      message: error.message,
    });

    // Sem resposta do servidor (rede/timeout): leitura usa o cache; gravação entra na fila para reenvio.
    const config = error.config || {};
    if (!error.response && error.code !== 'ERR_CANCELED' && !config.__doFila) {
      definirOnline(false);
      const metodo = metodoDe(config);
      const caminho = caminhoDe(config);
      if (metodo === 'get') {
        const cache = NAO_CACHEAR.test(caminho) ? undefined : await lerCache(chaveCacheDe(config));
        if (cache !== undefined) return respostaOffline(config, cache);
      } else if (enfileiravel(config)) {
        const tempId = metodo === 'post' ? -Date.now() : undefined;
        await enfileirar({
          metodo,
          url: config.url,
          params: config.params,
          dados: config.__corpoOriginal,
          chave: config.__chave || novaChaveIdempotencia(),
          tempId,
        });
        await aplicarEfeitoLocal(metodo, caminho, config.__corpoOriginal, tempId);
        return respostaOffline(config, { offline: true, queued: true, id: tempId }, 202);
      }
    }
    // Senha do Vale incorreta também responde 401, mas a sessão continua válida.
    const erroDeSenha = /senha/i.test(String(error.response?.data?.error || ''));
    if (error.response?.status === 401 && !erroDeSenha) {
      console.warn('⚠️ [API] Token inválido, limpando dados...');
      // Token expirado ou inválido
      await AsyncStorage.removeItem('userToken');
      await AsyncStorage.removeItem('userData');
      // Redirecionar para login será feito no contexto
    }
    return Promise.reject(error);
  }
);

registrarCliente(api);

export default api;
