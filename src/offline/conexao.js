import NetInfo from '@react-native-community/netinfo';

let online = true;
const ouvintes = new Set();

export const estaOnline = () => online;

export function definirOnline(valor) {
  if (online === valor) return;
  online = valor;
  ouvintes.forEach((fn) => fn(online));
}

export function observarConexao(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

// NetInfo só detecta a rede do aparelho; falhas de requisição também marcam offline (servidor fora do ar).
export function iniciarMonitorDeRede() {
  return NetInfo.addEventListener((estado) => {
    definirOnline(estado.isConnected !== false && estado.isInternetReachable !== false);
  });
}
