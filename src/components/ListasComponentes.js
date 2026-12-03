import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Alert, Pressable } from 'react-native';
import {
  Card,
  TextInput,
  Button,
  Text,
  Portal,
  Modal,
  Chip,
  IconButton,
  ActivityIndicator,
  Divider,
} from 'react-native-paper';
import api from '../services/api';
import ScrollView from './ScrollFormulario';
import { formatarValor } from '../utils/format';

const formatarQtd = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100).replace('.', ',') : '0';
};

const rotuloItem = (i) => `${i.nome}${i.unit ? ` (${i.unit})` : ''}`;

// Campo com rótulo fixo acima.
function Campo({ label, ...props }) {
  return (
    <View style={styles.campoWrap}>
      <Text style={styles.campoRotulo}>{label}</Text>
      <TextInput mode="outlined" dense theme={{ colors: { background: '#2a2a2a' } }} {...props} />
    </View>
  );
}

const ITEM_VAZIO = { valorExtra: '0', consomeQtd: '1', base: false, exclusivo: false };

// Cadastro/edição das listas salvas de componentes (modelos reutilizáveis).
export function ListasComponentesModal({ visible, onDismiss, estoque }) {
  const [listas, setListas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // null = lista de listas; objeto = formulário (id ausente = nova lista)
  const [form, setForm] = useState(null);
  const [busca, setBusca] = useState('');
  const [itemSel, setItemSel] = useState(null);
  const [cfg, setCfg] = useState(ITEM_VAZIO);

  const carregar = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/lista-componentes');
      setListas(res.data || []);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar as listas');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setForm(null);
    carregar();
  }, [visible]);

  const abrirForm = (lista) => {
    setBusca('');
    setItemSel(null);
    setCfg(ITEM_VAZIO);
    setForm(
      lista
        ? {
            id: lista.id,
            nome: lista.nome,
            itens: lista.itens.map((i) => ({
              estoqueId: i.estoqueId,
              nome: i.nome,
              unit: i.estoque?.unit,
              valorExtra: i.valorExtra,
              consomeQtd: i.consomeQtd,
              base: i.base,
              exclusivo: i.exclusivo,
            })),
          }
        : { nome: '', itens: [] }
    );
  };

  const adicionarItem = () => {
    if (!itemSel) return;
    setForm((f) => ({
      ...f,
      itens: [
        ...f.itens,
        {
          estoqueId: itemSel.id,
          nome: itemSel.name,
          unit: itemSel.unit,
          valorExtra: parseFloat(String(cfg.valorExtra).replace(',', '.')) || 0,
          consomeQtd: parseInt(cfg.consomeQtd, 10) || 1,
          base: cfg.base,
          exclusivo: cfg.exclusivo,
        },
      ],
    }));
    setItemSel(null);
    setBusca('');
    setCfg(ITEM_VAZIO);
  };

  const removerItem = (estoqueId) =>
    setForm((f) => ({ ...f, itens: f.itens.filter((i) => i.estoqueId !== estoqueId) }));

  const salvar = async () => {
    if (!form.nome.trim()) {
      Alert.alert('Atenção', 'Informe o nome da lista.');
      return;
    }
    if (form.itens.length === 0) {
      Alert.alert('Atenção', 'Adicione ao menos um item à lista.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        nome: form.nome.trim(),
        itens: form.itens.map(({ estoqueId, valorExtra, consomeQtd, base, exclusivo }) => ({
          estoqueId,
          valorExtra,
          consomeQtd,
          base,
          exclusivo,
        })),
      };
      if (form.id) await api.put(`/api/lista-componentes/${form.id}`, payload);
      else await api.post('/api/lista-componentes', payload);
      setForm(null);
      await carregar();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar a lista');
    } finally {
      setSaving(false);
    }
  };

  const excluir = (lista) => {
    Alert.alert('Excluir lista', `Deseja excluir a lista "${lista.nome}"? Os componentes já importados não são afetados.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/lista-componentes/${lista.id}`);
            await carregar();
          } catch (error) {
            Alert.alert('Erro', error.response?.data?.error || 'Erro ao excluir a lista');
          }
        },
      },
    ]);
  };

  const termo = busca.trim().toLowerCase();
  const jaNaLista = new Set((form?.itens || []).map((i) => i.estoqueId));
  const resultados = form
    ? estoque
        .filter((p) => !jaNaLista.has(p.id) && (!termo || `${p.name} ${p.unit}`.toLowerCase().includes(termo)))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.unit).localeCompare(String(b.unit)))
    : [];

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={styles.modal}>
        <ScrollView>
          {!form ? (
            <>
              <Text style={styles.titulo}>Listas de componentes</Text>
              <Text style={styles.dica}>
                Conjuntos de itens que sempre vão juntos. Importe uma lista em qualquer componente de um produto.
              </Text>
              {loading ? (
                <ActivityIndicator style={{ marginVertical: 16 }} color="#2196F3" />
              ) : listas.length === 0 ? (
                <Text style={styles.dica}>Nenhuma lista cadastrada.</Text>
              ) : (
                listas.map((lista) => (
                  <Card key={lista.id} style={styles.card}>
                    <Card.Content style={styles.cardLinha}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardNome}>{lista.nome}</Text>
                        <Text style={styles.resumo}>{lista.itens.length} item(ns)</Text>
                      </View>
                      <IconButton icon="pencil" size={18} iconColor="#90caf9" onPress={() => abrirForm(lista)} />
                      <IconButton icon="delete" size={18} iconColor="#FF5722" onPress={() => excluir(lista)} />
                    </Card.Content>
                  </Card>
                ))
              )}
              <Button mode="contained-tonal" icon="plus" onPress={() => abrirForm(null)} style={{ marginVertical: 12 }}>
                Nova lista
              </Button>
              <Button mode="outlined" onPress={onDismiss} textColor="#fff">
                Fechar
              </Button>
            </>
          ) : (
            <>
              <Text style={styles.titulo}>{form.id ? 'Editar lista' : 'Nova lista'}</Text>
              <Campo
                label="Nome da lista"
                placeholder="Ex.: Kit drink"
                value={form.nome}
                onChangeText={(v) => setForm((f) => ({ ...f, nome: v }))}
              />

              <Text style={styles.campoRotulo}>Itens ({form.itens.length})</Text>
              {form.itens.length === 0 && <Text style={styles.dica}>Nenhum item adicionado.</Text>}
              {form.itens.map((i) => (
                <View key={i.estoqueId} style={styles.itemLinha}>
                  <Text style={styles.itemTexto}>
                    • {rotuloItem(i)}
                    {i.valorExtra ? ` (+R$ ${formatarValor(i.valorExtra)})` : ''}
                    {i.base ? ' • base' : ''}
                    {i.exclusivo ? ' • exclusiva' : ''}
                    {i.consomeQtd > 1 ? ` • ocupa ${i.consomeQtd}` : ''}
                  </Text>
                  <IconButton icon="delete-outline" size={16} iconColor="#FF5722" onPress={() => removerItem(i.estoqueId)} />
                </View>
              ))}

              <Divider style={styles.divider} />
              <View style={styles.formItem}>
                {!itemSel ? (
                  <>
                    <Campo
                      label="Adicionar item: buscar no estoque"
                      placeholder="Nome ou unidade (ex.: Vibe, Dose)"
                      value={busca}
                      onChangeText={setBusca}
                      autoCapitalize="none"
                    />
                    {resultados.slice(0, 15).map((e) => (
                      <Pressable key={e.id} style={styles.resultado} onPress={() => setItemSel(e)}>
                        <Text style={styles.resultadoNome}>{e.name}</Text>
                        <Text style={styles.resultadoSub}>
                          {e.unit} • Estoque: {formatarQtd(e.quantity)}
                        </Text>
                      </Pressable>
                    ))}
                    {resultados.length === 0 && <Text style={styles.dica}>Nenhum item encontrado.</Text>}
                    {resultados.length > 15 && (
                      <Text style={styles.dica}>Mostrando 15 de {resultados.length}. Refine a busca.</Text>
                    )}
                  </>
                ) : (
                  <>
                    <Card style={styles.selecionado}>
                      <Card.Content style={styles.cardLinha}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardNome}>{itemSel.name}</Text>
                          <Text style={styles.resultadoSub}>{itemSel.unit}</Text>
                        </View>
                        <IconButton icon="close" size={18} iconColor="#FF5722" onPress={() => setItemSel(null)} />
                      </Card.Content>
                    </Card>
                    <Campo
                      label="Valor adicional deste componente (R$)"
                      value={cfg.valorExtra}
                      onChangeText={(v) => setCfg((c) => ({ ...c, valorExtra: v }))}
                      keyboardType="numeric"
                    />
                    <Campo
                      label="Ocupa quanto da quota (ex.: 2L ocupa 4)"
                      value={cfg.consomeQtd}
                      onChangeText={(v) => setCfg((c) => ({ ...c, consomeQtd: v }))}
                      keyboardType="numeric"
                    />
                    <View style={styles.chips}>
                      <Chip compact selected={cfg.base} onPress={() => setCfg((c) => ({ ...c, base: !c.base }))}>
                        Item base (já incluso)
                      </Chip>
                      <Chip
                        compact
                        selected={cfg.exclusivo}
                        onPress={() => setCfg((c) => ({ ...c, exclusivo: !c.exclusivo }))}
                      >
                        Exclusiva (fecha o grupo)
                      </Chip>
                    </View>
                    <Button mode="contained-tonal" icon="check" onPress={adicionarItem}>
                      Adicionar à lista
                    </Button>
                  </>
                )}
              </View>

              <View style={styles.botoes}>
                <Button
                  mode="outlined"
                  onPress={() => setForm(null)}
                  style={styles.botao}
                  textColor="#fff"
                  disabled={saving}
                >
                  Voltar
                </Button>
                <Button mode="contained" onPress={salvar} loading={saving} disabled={saving} style={styles.botao}>
                  Salvar lista
                </Button>
              </View>
            </>
          )}
        </ScrollView>
      </Modal>
    </Portal>
  );
}

// Escolha de uma lista salva para preencher as opções de um grupo de componentes.
export function ImportarListaModal({ visible, onDismiss, composicaoId, onImportado }) {
  const [listas, setListas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [importandoId, setImportandoId] = useState(null);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    api
      .get('/api/lista-componentes')
      .then((res) => setListas(res.data || []))
      .catch((error) =>
        Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar as listas')
      )
      .finally(() => setLoading(false));
  }, [visible]);

  const importar = async (lista) => {
    setImportandoId(lista.id);
    try {
      const { data } = await api.post(`/api/composicoes/${composicaoId}/importar-lista`, { listaId: lista.id });
      onDismiss();
      await onImportado();
      Alert.alert(
        'Lista importada',
        data.ignorados > 0
          ? `${data.importados} item(ns) adicionado(s). ${data.ignorados} ignorado(s) por já estarem no componente ou sem estoque vinculado.`
          : `${data.importados} item(ns) adicionado(s).`
      );
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao importar a lista');
    } finally {
      setImportandoId(null);
    }
  };

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={styles.modal}>
        <ScrollView>
          <Text style={styles.titulo}>Importar lista</Text>
          <Text style={styles.dica}>Os itens da lista escolhida são adicionados como opções deste componente.</Text>
          {loading ? (
            <ActivityIndicator style={{ marginVertical: 16 }} color="#2196F3" />
          ) : listas.length === 0 ? (
            <Text style={styles.dica}>Nenhuma lista cadastrada. Crie uma em "Listas de componentes" na tela de estoque.</Text>
          ) : (
            listas.map((lista) => (
              <Card key={lista.id} style={styles.card}>
                <Card.Content>
                  <Text style={styles.cardNome}>{lista.nome}</Text>
                  <Text style={styles.resumo}>{lista.itens.map(rotuloItem).join(', ')}</Text>
                  <Button
                    compact
                    mode="contained-tonal"
                    icon="download"
                    onPress={() => importar(lista)}
                    loading={importandoId === lista.id}
                    disabled={importandoId != null}
                    style={{ marginTop: 8, alignSelf: 'flex-start' }}
                  >
                    Importar
                  </Button>
                </Card.Content>
              </Card>
            ))
          )}
          <Button mode="outlined" onPress={onDismiss} textColor="#fff" style={{ marginTop: 12 }}>
            Cancelar
          </Button>
        </ScrollView>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modal: { backgroundColor: '#1a1a1a', padding: 20, margin: 20, borderRadius: 8, maxHeight: '85%' },
  titulo: { fontSize: 20, fontWeight: 'bold', marginBottom: 8, color: '#fff' },
  dica: { color: '#aaa', fontSize: 12, marginBottom: 12 },
  card: { backgroundColor: '#222', marginBottom: 10 },
  cardLinha: { flexDirection: 'row', alignItems: 'center' },
  cardNome: { color: '#fff', fontWeight: 'bold' },
  resumo: { color: '#999', fontSize: 12, marginTop: 2 },
  campoWrap: { marginBottom: 12 },
  campoRotulo: { color: '#ddd', fontSize: 13, fontWeight: '600', marginBottom: 4 },
  itemLinha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  itemTexto: { color: '#ccc', fontSize: 13, flex: 1, marginVertical: 2 },
  divider: { marginVertical: 10, backgroundColor: '#333' },
  formItem: {
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#333',
    backgroundColor: '#1c1c1c',
  },
  resultado: { paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#333' },
  resultadoNome: { color: '#fff', fontSize: 14, fontWeight: '600' },
  resultadoSub: { color: '#4CAF50', fontSize: 12, marginTop: 2 },
  selecionado: { backgroundColor: '#14261a', marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  botoes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  botao: { flex: 1, marginHorizontal: 4 },
});
