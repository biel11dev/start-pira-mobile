import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import axios from 'axios';
import { API_URL } from '../config/environment';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { definirOnline, estaOnline, iniciarMonitorDeRede, observarConexao } from './conexao';
import { descartarFalhas, listarFalhas, observarFila, reenviarFalhas, sincronizarFila } from './fila';

const INTERVALO_VERIFICACAO_MS = 20000;
const INTERVALO_PRECARGA_MS = 30 * 60 * 1000;

// Cadastros e dados de apoio baixados em segundo plano para as telas abrirem offline mesmo sem visita prévia.
const ROTAS_PRECARGA = [
  '/api/estoque_prod',
  '/api/products',
  '/api/categories',
  '/api/unit-equivalences',
  '/api/estoque-minimo',
  '/api/clients',
  '/api/pdv-config',
  '/api/pdv-formas-pagamento',
  '/api/pdv-taxas',
  '/api/pdv-cupons',
  '/api/pdv-origens',
  '/api/pdv-origem-saldo',
  '/api/pdv-caixa-controle/atual',
  '/api/pdv-saque/config',
  '/api/lista-compras',
  '/api/employees',
  '/api/machines',
  '/api/cadastrodesp',
  '/api/cat-desp-pessoal',
];

async function precarregar() {
  for (const rota of ROTAS_PRECARGA) {
    if (!estaOnline()) return;
    try {
      await api.get(rota);
    } catch (erro) {
      /* rota indisponível ou sem permissão: segue para a próxima */
    }
  }
}

const OfflineContext = createContext({ online: true, pendentes: 0, falhas: 0 });
export const useOffline = () => useContext(OfflineContext);

// Qualquer resposta HTTP (mesmo 404) indica que o servidor está acessível.
async function servidorAcessivel() {
  try {
    await axios.get(`${API_URL}/api/health`, { timeout: 5000, validateStatus: () => true });
    return true;
  } catch {
    return false;
  }
}

function OfflineBanner({ online, pendentes, falhas, sincronizando, precisaLogin, onSincronizar, onFalhas }) {
  const insets = useSafeAreaInsets();
  if (online && !pendentes && !falhas) return null;

  let texto;
  let cor;
  let aoTocar = onSincronizar;
  if (falhas > 0) {
    texto = `${falhas} pend\u00eancia(s) n\u00e3o puderam ser enviadas \u2014 toque para ver`;
    cor = '#b71c1c';
    aoTocar = onFalhas;
  } else if (!online) {
    texto = `Sem conex\u00e3o \u2014 usando dados salvos${pendentes ? ` \u2022 ${pendentes} aguardando envio` : ''}`;
    cor = '#b26a00';
  } else if (precisaLogin) {
    texto = 'Sess\u00e3o expirada \u2014 saia e entre novamente para sincronizar';
    cor = '#b71c1c';
  } else {
    texto = sincronizando ? `Sincronizando ${pendentes} pend\u00eancia(s)...` : `${pendentes} aguardando envio \u2014 toque para sincronizar`;
    cor = '#1565c0';
  }

  return (
    <Pressable onPress={aoTocar} style={[styles.banner, { backgroundColor: cor, paddingBottom: 6 + insets.bottom }]}>
      <Text style={styles.bannerTexto}>{texto}</Text>
    </Pressable>
  );
}

export function OfflineProvider({ children }) {
  const { signed } = useAuth();
  const signedRef = useRef(signed);
  signedRef.current = signed;

  const [online, setOnline] = useState(estaOnline());
  const [fila, setFila] = useState({ pendentes: 0, falhas: 0, sincronizando: false, precisaLogin: false });

  useEffect(() => observarConexao(setOnline), []);
  useEffect(() => observarFila(setFila), []);
  useEffect(() => iniciarMonitorDeRede(), []);

  // Conectou (ou fez login): envia o que ficou pendente e atualiza os dados guardados.
  const ultimaPrecarga = useRef(0);
  useEffect(() => {
    if (!online || !signed) return;
    (async () => {
      await sincronizarFila();
      if (Date.now() - ultimaPrecarga.current > INTERVALO_PRECARGA_MS) {
        ultimaPrecarga.current = Date.now();
        await precarregar();
      }
    })();
  }, [online, signed]);

  const verificar = useCallback(async () => {
    if (!estaOnline()) {
      if (await servidorAcessivel()) definirOnline(true);
    } else if (signedRef.current) {
      sincronizarFila();
    }
  }, []);

  useEffect(() => {
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') verificar();
    });
    const timer = setInterval(verificar, INTERVALO_VERIFICACAO_MS);
    return () => {
      assinatura.remove();
      clearInterval(timer);
    };
  }, [verificar]);

  const sincronizarAgora = useCallback(async () => {
    if (!estaOnline() && (await servidorAcessivel())) definirOnline(true);
    sincronizarFila();
  }, []);

  const mostrarFalhas = useCallback(async () => {
    const itens = await listarFalhas();
    const resumo = itens
      .slice(0, 3)
      .map((i) => `\u2022 ${i.metodo.toUpperCase()} ${String(i.url).split('?')[0]}: ${i.erro}`)
      .join('\n');
    Alert.alert('Pend\u00eancias com erro', `${resumo}${itens.length > 3 ? `\n... e mais ${itens.length - 3}` : ''}`, [
      { text: 'Fechar', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => descartarFalhas() },
      { text: 'Tentar novamente', onPress: () => reenviarFalhas() },
    ]);
  }, []);

  return (
    <OfflineContext.Provider value={{ online, ...fila, sincronizarAgora }}>
      {children}
      <OfflineBanner
        online={online}
        {...fila}
        onSincronizar={sincronizarAgora}
        onFalhas={mostrarFalhas}
      />
    </OfflineContext.Provider>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingTop: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  bannerTexto: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
