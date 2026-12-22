import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Portal, Modal, Text, TextInput, Button } from 'react-native-paper';

const DIA_MS = 86400000;

const pad = (n) => String(n).padStart(2, '0');

export const hojeISO = () => {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};

const mascaraData = (texto) => {
  const d = texto.replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
};

// DD/MM/AAAA -> AAAA-MM-DD (null se inválida)
const brParaISO = (br) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br || '');
  if (!m) return null;
  const [, d, mo, y] = m;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  if (dt.getUTCFullYear() !== +y || dt.getUTCMonth() !== +mo - 1 || dt.getUTCDate() !== +d) return null;
  return `${y}-${mo}-${d}`;
};

export const isoParaBR = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

const diasEntre = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DIA_MS);

// Período da 1ª solicitação de follow-up; a duração (fim - início) vira a recorrência em dias.
export default function FollowUpPeriodoModal({ visible, inicio, fim, onConfirmar, onCancelar }) {
  const [inicioBR, setInicioBR] = useState('');
  const [fimBR, setFimBR] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (visible) {
      setInicioBR(isoParaBR(inicio));
      setFimBR(isoParaBR(fim));
      setErro('');
    }
  }, [visible]);

  const inicioISO = brParaISO(inicioBR);
  const fimISO = brParaISO(fimBR);
  const intervalo = inicioISO && fimISO && diasEntre(fimISO, inicioISO) >= 0 ? Math.max(1, diasEntre(fimISO, inicioISO)) : null;

  const confirmar = () => {
    if (!inicioISO || !fimISO) return setErro('Informe as duas datas no formato DD/MM/AAAA.');
    if (diasEntre(inicioISO, hojeISO()) < 0) return setErro('A data inicial não pode ser anterior a hoje.');
    if (diasEntre(fimISO, inicioISO) < 0) return setErro('A data final não pode ser anterior à inicial.');
    onConfirmar({ inicio: inicioISO, fim: fimISO });
  };

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onCancelar} contentContainerStyle={styles.modal}>
        <Text style={styles.titulo}>Período do follow-up</Text>
        <Text style={styles.texto}>
          Informe quando a primeira verificação deste item deve aparecer. A duração do período
          define a recorrência das próximas verificações.
        </Text>
        <TextInput
          label="De (DD/MM/AAAA)"
          value={inicioBR}
          onChangeText={(t) => { setInicioBR(mascaraData(t)); setErro(''); }}
          mode="outlined"
          keyboardType="number-pad"
          maxLength={10}
          style={styles.input}
          theme={{ colors: { background: '#2a2a2a' } }}
        />
        <TextInput
          label="Até (DD/MM/AAAA)"
          value={fimBR}
          onChangeText={(t) => { setFimBR(mascaraData(t)); setErro(''); }}
          mode="outlined"
          keyboardType="number-pad"
          maxLength={10}
          style={styles.input}
          theme={{ colors: { background: '#2a2a2a' } }}
        />
        {intervalo ? (
          <Text style={styles.info}>
            Recorrência: a cada {intervalo} dia{intervalo > 1 ? 's' : ''}, a partir de {inicioBR}.
          </Text>
        ) : null}
        {erro ? <Text style={styles.erro}>{erro}</Text> : null}
        <Button mode="contained" onPress={confirmar} style={styles.botao}>
          Confirmar
        </Button>
        <Button mode="outlined" onPress={onCancelar} textColor="#fff" style={styles.botao}>
          Cancelar
        </Button>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modal: { backgroundColor: '#1a1a1a', padding: 20, margin: 20, borderRadius: 8 },
  titulo: { color: '#fff', fontSize: 18, fontWeight: 'bold', marginBottom: 8 },
  texto: { color: '#bbb', fontSize: 13, marginBottom: 12 },
  input: { marginBottom: 10, backgroundColor: '#2a2a2a' },
  info: { color: '#4caf50', marginBottom: 8 },
  erro: { color: '#ff6b6b', marginBottom: 8 },
  botao: { marginTop: 8 },
});
