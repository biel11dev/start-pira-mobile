import React, { useMemo, useState } from 'react';
import { View, FlatList, Pressable, StyleSheet } from 'react-native';
import { Portal, Modal, Text, TextInput, Button, Icon } from 'react-native-paper';

// Compara sem acentos e sem diferenciar maiúsculas/minúsculas.
const normalizar = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// Select com busca embutida: abre uma lista filtrável em modal.
export default function SelectPesquisavel({
  value,
  options,
  onChange,
  placeholder = 'Selecione',
  titulo,
  style,
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');

  const selecionada = options.find((o) => o.value === value);

  const filtradas = useMemo(() => {
    const termo = normalizar(busca.trim());
    return termo ? options.filter((o) => normalizar(o.label).includes(termo)) : options;
  }, [options, busca]);

  const fechar = () => {
    setAberto(false);
    setBusca('');
  };

  const escolher = (opcao) => {
    onChange(opcao.value);
    fechar();
  };

  return (
    <>
      <Pressable style={[styles.campo, style]} onPress={() => setAberto(true)}>
        <Text style={[styles.campoTexto, !selecionada && styles.placeholder]} numberOfLines={1}>
          {selecionada ? selecionada.label : placeholder}
        </Text>
        <Icon source="menu-down" size={24} color="#333" />
      </Pressable>

      <Portal>
        <Modal visible={aberto} onDismiss={fechar} contentContainerStyle={styles.modal}>
          {titulo ? <Text style={styles.titulo}>{titulo}</Text> : null}
          <TextInput
            mode="outlined"
            dense
            placeholder="Buscar..."
            value={busca}
            onChangeText={setBusca}
            autoCapitalize="none"
            style={styles.busca}
          />
          <FlatList
            data={filtradas}
            keyExtractor={(o) => String(o.value)}
            keyboardShouldPersistTaps="handled"
            style={styles.lista}
            ListEmptyComponent={<Text style={styles.vazio}>Nenhum resultado.</Text>}
            renderItem={({ item }) => (
              <Pressable
                style={[styles.item, item.value === value && styles.itemSelecionado]}
                onPress={() => escolher(item)}
              >
                <Text style={styles.itemTexto}>{item.label}</Text>
                {item.value === value ? <Icon source="check" size={18} color="#2e7d32" /> : null}
              </Pressable>
            )}
          />
          <Button mode="outlined" onPress={fechar} style={styles.fechar}>
            Cancelar
          </Button>
        </Modal>
      </Portal>
    </>
  );
}

const styles = StyleSheet.create({
  campo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#ccc',
    paddingHorizontal: 12,
    minHeight: 48,
    marginBottom: 12,
  },
  campoTexto: {
    flex: 1,
    fontSize: 15,
    color: '#111',
  },
  placeholder: {
    color: '#777',
  },
  modal: {
    backgroundColor: '#fff',
    padding: 16,
    margin: 20,
    borderRadius: 8,
    maxHeight: '80%',
  },
  titulo: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#111',
    marginBottom: 8,
  },
  busca: {
    marginBottom: 8,
  },
  lista: {
    flexGrow: 0,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  itemSelecionado: {
    backgroundColor: '#f1f8e9',
  },
  itemTexto: {
    flex: 1,
    fontSize: 15,
    color: '#111',
  },
  vazio: {
    textAlign: 'center',
    padding: 16,
    color: '#555',
  },
  fechar: {
    marginTop: 12,
  },
});
