import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Alert,
  Pressable,
} from 'react-native';
import {
  Appbar,
  Card,
  TextInput,
  Button,
  Text,
  FAB,
  Portal,
  Modal,
  Searchbar,
  Chip,
  Menu,
  Divider,
  IconButton,
  Icon,
  ActivityIndicator,
  SegmentedButtons,
} from 'react-native-paper';
import api from '../services/api';
import ScrollView from '../components/ScrollFormulario';
import { formatarValor, formatarCampo, paraNumero } from '../utils/format';
import { contemTexto } from '../utils/normalizarEntrada';
import FollowUpPeriodoModal, { isoParaBR } from '../components/FollowUpPeriodoModal';
import { useAuth } from '../context/AuthContext';
import ListaPorCategoria from '../components/ListaPorCategoria';
import SelectPesquisavel from '../components/SelectPesquisavel';
import { ListasComponentesModal, ImportarListaModal } from '../components/ListasComponentes';

// Campo com rótulo fixo acima (evita rótulos longos cortados/sobrepostos nos formulários de componente).
function CampoComRotulo({ label, style, ...props }) {
  return (
    <View style={[styles.campoRotuloWrap, style]}>
      <Text style={styles.campoRotulo}>{label}</Text>
      <TextInput mode="outlined" dense theme={{ colors: { background: '#2a2a2a' } }} {...props} />
    </View>
  );
}

// Quantidade em estoque sem casas decimais inúteis (ex.: 12 ou 0,5).
function formatarQtd(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

const mesmaUnidade = (a, b) =>
  String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

export default function EstoqueScreen({ navigation }) {
  const { user } = useAuth();
  const isAdmin = user?.permissions?.acessos === true;
  const [estoque, setEstoque] = useState([]);
  const [minimoMap, setMinimoMap] = useState({}); // estoqueId -> quantidadeMinima
  const [catalogo, setCatalogo] = useState([]); // /api/products
  const [busca, setBusca] = useState('');
  const [loading, setLoading] = useState(false);

  // Entrada de estoque (sem preço)
  const [entradaVisible, setEntradaVisible] = useState(false);
  const [entradaProduto, setEntradaProduto] = useState(null);
  const [entradaBusca, setEntradaBusca] = useState('');
  const [entradaQuantidade, setEntradaQuantidade] = useState('');
  const [entradaUnidade, setEntradaUnidade] = useState('un');
  const [entradaValor, setEntradaValor] = useState('');
  const [entradaCusto, setEntradaCusto] = useState('');
  const [entradaPickerVisible, setEntradaPickerVisible] = useState(false);
  const [savingEntrada, setSavingEntrada] = useState(false);

  // Quantidade ideal (mínimo)
  const [minimoVisible, setMinimoVisible] = useState(false);
  const [minimoItem, setMinimoItem] = useState(null);
  const [minimoValor, setMinimoValor] = useState('');
  const [savingMinimo, setSavingMinimo] = useState(false);

  // Conversão manual
  const [convVisible, setConvVisible] = useState(false);
  const [convItem, setConvItem] = useState(null);
  const [convModo, setConvModo] = useState('base'); // 'base' | 'empacotar' | 'dose'
  const [convQuantidade, setConvQuantidade] = useState('');
  const [convUnidadeAlvo, setConvUnidadeAlvo] = useState('');
  const [convDoseUnidade, setConvDoseUnidade] = useState('');
  const [convDoseRendimento, setConvDoseRendimento] = useState('');
  const [convDoseValor, setConvDoseValor] = useState('');
  const [savingConv, setSavingConv] = useState(false);

  // Editar item de estoque
  const [editVisible, setEditVisible] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', quantity: '', unit: '', value: '', valuecusto: '', contabiliza: true, followUpInicio: '', followUpFim: '' });
  const [followUpModalVisible, setFollowUpModalVisible] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Excluir item de estoque (com senha)
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [deleteItem, setDeleteItem] = useState(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Componente (composição)
  const [compVisible, setCompVisible] = useState(false);
  const [compItem, setCompItem] = useState(null);
  const [composicoes, setComposicoes] = useState([]);
  const [loadingComp, setLoadingComp] = useState(false);
  const [novaCompNome, setNovaCompNome] = useState('');
  const [novaCompObrigatorio, setNovaCompObrigatorio] = useState(false);
  // Montagem (ex.: Pastel com vários sabores)
  const [novaCompMontagem, setNovaCompMontagem] = useState(false);
  const [novaCompMaxPorcoes, setNovaCompMaxPorcoes] = useState('4');
  const [novaCompGratis, setNovaCompGratis] = useState('2');
  const [novaCompAdicional, setNovaCompAdicional] = useState('2.50');
  const [editMontagemId, setEditMontagemId] = useState(null);
  const [montagemEdit, setMontagemEdit] = useState({ montagem: false, maxOpcoes: '4', porcoesGratis: '2', valorAdicional: '2.50' });
  const [savingComp, setSavingComp] = useState(false);
  const [opcaoBusca, setOpcaoBusca] = useState('');
  const [opcaoGrupoId, setOpcaoGrupoId] = useState(null);
  const [novaOpcaoValorExtra, setNovaOpcaoValorExtra] = useState('0');
  const [editOpcaoId, setEditOpcaoId] = useState(null);
  const [editOpcaoValor, setEditOpcaoValor] = useState('0');
  const [novaOpcaoExclusiva, setNovaOpcaoExclusiva] = useState(false);
  const [novaOpcaoBase, setNovaOpcaoBase] = useState(false);
  const [novaOpcaoConsumo, setNovaOpcaoConsumo] = useState('1');
  const [opcaoItemSel, setOpcaoItemSel] = useState(null); // item do estoque escolhido para virar opção
  const [gruposAbertos, setGruposAbertos] = useState({}); // id do grupo -> expandido
  const [novoCompAberto, setNovoCompAberto] = useState(false);

  // Listas salvas de componentes
  const [listasVisible, setListasVisible] = useState(false);
  const [importGrupoId, setImportGrupoId] = useState(null);
  // Combo (variação de venda: conjunto de produtos vendidos juntos)
  const [comboVisible, setComboVisible] = useState(false);
  const [comboItem, setComboItem] = useState(null);
  const [comboAtivo, setComboAtivo] = useState(false);
  const [comboNome, setComboNome] = useState('');
  const [savingCombo, setSavingCombo] = useState(false);

  // Unidades fracionais cadastradas (ex.: Dose) — para desmembramento automático
  const [unidadesFracionais, setUnidadesFracionais] = useState([]);
  // Mapa completo de equivalências de unidade (unitName -> { value, isFractional, fractionalValue })
  const [equivMap, setEquivMap] = useState({});

  useEffect(() => {
    carregarTudo();
  }, []);

  const carregarTudo = async () => {
    setLoading(true);
    try {
      const [est, min, cat, eqs] = await Promise.all([
        api.get('/api/estoque_prod'),
        api.get('/api/estoque-minimo'),
        api.get('/api/products'),
        api.get('/api/unit-equivalences'),
      ]);
      setEstoque(est.data || []);
      const mmap = {};
      (min.data || []).forEach((m) => {
        mmap[m.estoqueId] = m.quantidadeMinima;
      });
      setMinimoMap(mmap);
      setCatalogo(cat.data || []);
      setUnidadesFracionais(
        (eqs.data || [])
          .filter((e) => e.isFractional && e.fractionalValue > 0)
          .map((e) => e.unitName)
      );
      const emap = {};
      (eqs.data || []).forEach((e) => { emap[e.unitName] = e; });
      setEquivMap(emap);
    } catch (error) {
      console.error('❌ Erro ao carregar estoque:', error);
      Alert.alert('Erro', 'Não foi possível carregar o estoque');
    } finally {
      setLoading(false);
    }
  };

  // Existe unidade de medida MAIOR (irmã) do mesmo produto com estoque para conversão?
  // Unidades fracionais só são geradas a partir da unidade-pai não fracional.
  const temConversaoDisponivel = (item) => {
    if (!item?.productId) return false;
    if (item.controlaMontante) return false; // montante já cobre todas as unidades do produto
    const currentEq = equivMap[item.unit];
    const siblings = estoque.filter(
      (e) => e.productId === item.productId && e.id !== item.id && (e.quantity ?? 0) >= 1
    );
    for (const sib of siblings) {
      const sibEq = equivMap[sib.unit];
      if (sibEq?.isFractional) continue;
      if (currentEq?.isFractional) {
        if ((currentEq.fractionalValue || 0) > 0) return true;
        continue;
      }
      if ((sibEq?.value || 1) > (currentEq?.value || 1)) return true;
    }
    return false;
  };

  // ===== Controle por montante (ML): prévia e ativação/desativação por produto =====
  const alternarMontante = async (item) => {
    try {
      const { data: prev } = await api.get(`/api/estoque_prod/montante/preview/${item.productId}`);
      if (prev.ativo) {
        Alert.alert(
          'Controle por montante',
          `"${prev.nome}" usa controle por montante (${prev.montanteMl} ML).\n\nDesativar e voltar à conversão padrão entre unidades?`,
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Desativar',
              style: 'destructive',
              onPress: async () => {
                try {
                  await api.post('/api/estoque_prod/montante/desativar', { productId: item.productId });
                  carregarTudo();
                } catch (error) {
                  Alert.alert('Erro', error.response?.data?.error || 'Erro ao desativar');
                }
              },
            },
          ]
        );
        return;
      }
      if (prev.semMl.length > 0) {
        Alert.alert('Atenção', `Inclua o ML na unidade ou no nome de: ${prev.semMl.map((d) => d.unit).join(', ')}.`);
        return;
      }
      const linhas = prev.resultado.map((r) => `• ${r.unit} (${r.ml}ML): ${r.quantidadeAtual} → ${r.quantidadeNova}`).join('\n');
      Alert.alert(
        'Ativar controle por montante?',
        `"${prev.nome}"\nMontante: ${prev.montanteMl} ML\n\n${linhas}`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Ativar',
            onPress: async () => {
              try {
                await api.post('/api/estoque_prod/montante/ativar', { productId: item.productId });
                carregarTudo();
              } catch (error) {
                Alert.alert('Erro', error.response?.data?.error || 'Erro ao ativar');
              }
            },
          },
        ]
      );
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao consultar o montante');
    }
  };

  const estaEmFalta = (item) => {
    const qtd = item.quantity ?? 0;
    const min = minimoMap[item.id];
    const emFaltaBase = min != null ? qtd <= min : qtd <= 0;
    if (!emFaltaBase) return false;
    // Não está em falta se houver unidade de medida maior disponível para conversão.
    if (temConversaoDisponivel(item)) return false;
    return true;
  };

  const unidadesDisponiveisEntrada = () => {
    if (!entradaProduto) return ['un'];
    const unidades = [];
    if (entradaProduto.unit) unidades.push(entradaProduto.unit);
    (entradaProduto.estoqueItems || []).forEach((item) => {
      if (item?.unit) unidades.push(item.unit);
    });
    // Unidades comercializáveis configuradas para ESTE produto (base de cadastro).
    // Só as unidades atreladas ao produto — não todas as fracionais do sistema.
    if (entradaProduto.unitPrices && typeof entradaProduto.unitPrices === 'object') {
      Object.keys(entradaProduto.unitPrices).forEach((unit) => {
        if (unit && !unidades.includes(unit)) unidades.push(unit);
      });
    }
    return unidades.length ? [...new Set(unidades.filter(Boolean))] : ['un'];
  };

  // ===== Entrada de estoque (sem preço de custo/venda) =====
  // Estoque atual do produto na unidade informada (0 quando ainda não há registro).
  const qtdEstoqueNaUnidade = (productId, unit) =>
    estoque.find((e) => e.productId === productId && mesmaUnidade(e.unit, unit))?.quantity ?? 0;

  // Unidade do item de estoque vinculado a uma op\u00e7\u00e3o de componente.
  const unidadeDaOpcao = (op) => estoque.find((e) => e.id === op.estoqueId)?.unit;

  const abrirEntrada = () => {
    setEntradaProduto(null);
    setEntradaBusca('');
    setEntradaQuantidade('');
    setEntradaUnidade('un');
    setEntradaValor('');
    setEntradaCusto('');
    setEntradaPickerVisible(false);
    setEntradaVisible(true);
  };

  // Pré-preenche venda/custo conforme a unidade escolhida (usa unitPrices do
  // produto quando existir; senão o valor padrão do cadastro). Continua editável.
  useEffect(() => {
    if (!entradaProduto) return;
    const opcoes = unidadesDisponiveisEntrada();
    if (!opcoes.includes(entradaUnidade)) {
      setEntradaUnidade(opcoes[0] || 'un');
      return;
    }
    // Resolve o preço da unidade selecionada: casa a chave exata e, se não achar,
    // tenta por nome normalizado (ignora caixa/espaços) para evitar divergências
    // entre a unidade da base de cadastro e a unidade escolhida na entrada.
    const up =
      entradaProduto.unitPrices && typeof entradaProduto.unitPrices === 'object'
        ? entradaProduto.unitPrices
        : {};
    let cfg = up[entradaUnidade];
    if (!cfg && entradaUnidade) {
      const alvo = String(entradaUnidade).trim().toLowerCase();
      const chave = Object.keys(up).find(
        (k) => String(k).trim().toLowerCase() === alvo
      );
      if (chave) cfg = up[chave];
    }
    setEntradaValor(
      cfg && cfg.value != null
        ? formatarCampo(cfg.value)
        : entradaProduto.value != null
        ? formatarCampo(entradaProduto.value)
        : ''
    );
    setEntradaCusto(
      cfg && cfg.cost != null
        ? formatarCampo(cfg.cost)
        : entradaProduto.valuecusto != null
        ? formatarCampo(entradaProduto.valuecusto)
        : ''
    );
  }, [entradaProduto, entradaUnidade, unidadesFracionais]);

  const confirmarEntrada = async () => {
    if (!entradaProduto || !entradaQuantidade || !entradaUnidade) {
      Alert.alert('Atenção', 'Selecione o produto, informe a quantidade e a unidade.');
      return;
    }
    setSavingEntrada(true);
    try {
      const valorNum = parseFloat(String(entradaValor).replace(',', '.'));
      const custoNum = parseFloat(String(entradaCusto).replace(',', '.'));
      await api.post('/api/estoque_prod/entrada', {
        productId: entradaProduto.id,
        quantity: parseInt(entradaQuantidade, 10),
        unit: entradaUnidade,
        value: isNaN(valorNum) ? undefined : valorNum,
        valuecusto: isNaN(custoNum) ? undefined : custoNum,
      });
      Alert.alert('Sucesso', 'Entrada registrada no estoque!');
      setEntradaVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao dar entrada');
    } finally {
      setSavingEntrada(false);
    }
  };

  // ===== Quantidade ideal (mínimo) =====
  const abrirMinimo = (item) => {
    setMinimoItem(item);
    setMinimoValor(minimoMap[item.id] != null ? String(minimoMap[item.id]) : '');
    setMinimoVisible(true);
  };

  const salvarMinimo = async () => {
    if (!minimoItem) return;
    const valor = parseFloat(minimoValor);
    setSavingMinimo(true);
    try {
      if (!minimoValor || isNaN(valor) || valor <= 0) {
        await api.delete(`/api/estoque-minimo/${minimoItem.id}`);
        Alert.alert('Sucesso', 'Quantidade ideal removida.');
      } else {
        await api.post('/api/estoque-minimo', {
          estoqueId: minimoItem.id,
          quantidadeMinima: valor,
        });
        Alert.alert('Sucesso', 'Quantidade ideal definida.');
      }
      setMinimoVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar quantidade ideal');
    } finally {
      setSavingMinimo(false);
    }
  };

  // ===== Conversão manual =====
  // const abrirConversao = (item) => {
  //   setConvItem(item);
  //   setConvModo('base');
  //   setConvQuantidade('');
  //   setConvUnidadeAlvo('');
  //   setConvDoseUnidade('');
  //   setConvDoseRendimento('');
  //   setConvDoseValor('');
  //   setConvVisible(true);
  // };

  const confirmarConversao = async () => {
    if (!convItem || !convQuantidade) {
      Alert.alert('Atenção', 'Informe a quantidade a converter.');
      return;
    }
    setSavingConv(true);
    try {
      if (convModo === 'base') {
        await api.post('/api/estoque_prod/converter', {
          estoqueId: convItem.id,
          quantityToConvert: parseInt(convQuantidade, 10),
        });
      } else if (convModo === 'empacotar') {
        if (!convUnidadeAlvo) {
          Alert.alert('Atenção', 'Informe a unidade de destino (ex: fardo, caixa).');
          setSavingConv(false);
          return;
        }
        await api.post('/api/estoque_prod/converter-reverso', {
          estoqueId: convItem.id,
          targetUnit: convUnidadeAlvo,
          quantityPacked: parseInt(convQuantidade, 10),
        });
      } else {
        // Porção / Dose (ex: 1 Garrafa -> 9 Doses)
        if (!convDoseUnidade.trim() || !convDoseRendimento || parseFloat(convDoseRendimento) <= 0) {
          Alert.alert('Atenção', 'Informe a unidade de destino e o rendimento por unidade.');
          setSavingConv(false);
          return;
        }
        await api.post('/api/estoque_prod/converter-dose', {
          estoqueId: convItem.id,
          quantityToConvert: parseInt(convQuantidade, 10),
          targetUnit: convDoseUnidade.trim(),
          yieldPerUnit: parseFloat(convDoseRendimento),
          targetValue: convDoseValor ? parseFloat(convDoseValor) : null,
          targetValueCusto: null,
        });
      }
      Alert.alert('Sucesso', 'Conversão realizada!');
      setConvVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro na conversão');
    } finally {
      setSavingConv(false);
    }
  };

  // ===== Editar item de estoque =====
  const abrirEdicao = (item) => {
    setEditItem(item);
    setEditForm({
      name: item.name || '',
      quantity: String(item.quantity ?? ''),
      unit: item.unit || '',
      value: formatarCampo(item.value),
      valuecusto: formatarCampo(item.valuecusto),
      contabiliza: item.contabiliza !== false,
      // Período já agendado: o fim é o início + recorrência
      followUpInicio: item.followUpInicio ? String(item.followUpInicio).slice(0, 10) : '',
      followUpFim: item.followUpInicio && item.followUpIntervaloDias
        ? new Date(Date.parse(String(item.followUpInicio).slice(0, 10)) + item.followUpIntervaloDias * 86400000).toISOString().slice(0, 10)
        : '',
    });
    setEditVisible(true);
  };

  const salvarEdicao = async () => {
    if (!editItem || !editForm.name.trim()) {
      Alert.alert('Atenção', 'Informe o nome do item.');
      return;
    }
    if (editForm.contabiliza === false && editItem.contabiliza !== false && !editForm.followUpInicio) {
      Alert.alert('Atenção', 'Defina o período do follow-up para itens que não contabilizam estoque.');
      setFollowUpModalVisible(true);
      return;
    }
    setSavingEdit(true);
    try {
      await api.put(`/api/estoque_prod/${editItem.id}`, {
        name: editForm.name.trim(),
        quantity: parseInt(editForm.quantity, 10) || 0,
        unit: editForm.unit || 'un',
        value: paraNumero(editForm.value) || 0,
        valuecusto: paraNumero(editForm.valuecusto) || 0,
        categoryId: editItem.categoryId ?? editItem.category?.id ?? null,
        contabiliza: editForm.contabiliza !== false,
        ...(editForm.contabiliza === false && editForm.followUpInicio
          ? { followUpInicio: editForm.followUpInicio, followUpFim: editForm.followUpFim }
          : {}),
      });
      Alert.alert('Sucesso', 'Item atualizado!');
      setEditVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao atualizar item');
    } finally {
      setSavingEdit(false);
    }
  };

  // ===== Excluir item de estoque (com senha) =====
  const abrirExclusao = (item) => {
    setDeleteItem(item);
    setDeletePassword('');
    setDeleteVisible(true);
  };

  const confirmarExclusao = async () => {
    if (!deleteItem) return;
    if (!deletePassword) {
      Alert.alert('Atenção', 'Informe sua senha para confirmar.');
      return;
    }
    setDeleteLoading(true);
    try {
      await api.post('/api/verify-password', {
        username: user?.username,
        password: deletePassword,
      });
      await api.delete(`/api/estoque_prod/${deleteItem.id}`);
      Alert.alert('Sucesso', 'Item excluído!');
      setDeleteVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Senha incorreta ou erro ao excluir');
    } finally {
      setDeleteLoading(false);
    }
  };

  // ===== Componente (composição) =====
  const abrirComponente = async (item) => {
    setCompItem(item);
    setNovaCompNome('');
    setNovaCompObrigatorio(false);
    setNovaCompMontagem(false);
    setNovaCompMaxPorcoes('4');
    setNovaCompGratis('2');
    setNovaCompAdicional('2.50');
    setOpcaoBusca('');
    setOpcaoGrupoId(null);
    setOpcaoItemSel(null);
    setGruposAbertos({});
    setNovoCompAberto(false);
    setNovaOpcaoValorExtra('0');
    setEditOpcaoId(null);
    setEditOpcaoValor('0');
    setCompVisible(true);
    await carregarComposicoes(item.id);
  };

  const alternarGrupo = (grupoId) => {
    setGruposAbertos((prev) => ({ ...prev, [grupoId]: !prev[grupoId] }));
  };

  // Abre/fecha o formulário de nova opção de um grupo, sempre recomeçando da busca.
  const alternarFormOpcao = (grupoId) => {
    const abrindo = opcaoGrupoId !== grupoId;
    setOpcaoGrupoId(abrindo ? grupoId : null);
    setOpcaoItemSel(null);
    setOpcaoBusca('');
    setNovaOpcaoValorExtra('0');
    setNovaOpcaoExclusiva(false);
    setNovaOpcaoBase(false);
    setNovaOpcaoConsumo('1');
  };

  const carregarComposicoes = async (estoqueId) => {
    setLoadingComp(true);
    try {
      const resp = await api.get(`/api/composicoes/${estoqueId}`);
      setComposicoes(resp.data || []);
    } catch (error) {
      console.error('Erro ao carregar composições:', error);
      setComposicoes([]);
    } finally {
      setLoadingComp(false);
    }
  };

  const adicionarGrupoComponente = async () => {
    if (!compItem || !novaCompNome.trim()) {
      Alert.alert('Atenção', 'Informe o nome do componente.');
      return;
    }
    setSavingComp(true);
    try {
      const montagem = novaCompMontagem;
      const maxP = montagem ? (parseInt(novaCompMaxPorcoes) || 4) : 1;
      await api.post('/api/composicoes', {
        estoqueId: compItem.id,
        nome: novaCompNome.trim(),
        descricao: '',
        obrigatorio: montagem ? true : novaCompObrigatorio,
        multiplo: montagem,
        minOpcoes: montagem ? 1 : (novaCompObrigatorio ? 1 : 0),
        maxOpcoes: maxP,
        porcoesGratis: montagem ? (parseInt(novaCompGratis) || 0) : 0,
        valorAdicional: montagem ? (parseFloat(String(novaCompAdicional).replace(',', '.')) || 0) : 0,
        ordem: composicoes.length,
      });
      setNovaCompNome('');
      setNovaCompObrigatorio(false);
      setNovaCompMontagem(false);
      setNovaCompMaxPorcoes('4');
      setNovaCompGratis('2');
      setNovaCompAdicional('2.50');
      setNovoCompAberto(false);
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao criar componente');
    } finally {
      setSavingComp(false);
    }
  };

  const abrirEdicaoMontagem = (grupo) => {
    const isMont = grupo.multiplo && (grupo.valorAdicional || 0) > 0;
    setEditMontagemId(grupo.id);
    setMontagemEdit({
      montagem: isMont,
      maxOpcoes: String(grupo.maxOpcoes && grupo.maxOpcoes > 1 ? grupo.maxOpcoes : 4),
      porcoesGratis: String(grupo.porcoesGratis || 2),
      valorAdicional: String(grupo.valorAdicional || 2.5),
    });
  };

  const salvarMontagemGrupo = async (grupo) => {
    try {
      const m = montagemEdit;
      await api.put(`/api/composicoes/${grupo.id}`, {
        nome: grupo.nome,
        descricao: grupo.descricao || '',
        obrigatorio: m.montagem ? true : grupo.obrigatorio,
        multiplo: m.montagem ? true : grupo.multiplo,
        minOpcoes: 1,
        maxOpcoes: m.montagem ? (parseInt(m.maxOpcoes) || 4) : grupo.maxOpcoes,
        porcoesGratis: m.montagem ? (parseInt(m.porcoesGratis) || 0) : 0,
        valorAdicional: m.montagem ? (parseFloat(String(m.valorAdicional).replace(',', '.')) || 0) : 0,
        ordem: grupo.ordem || 0,
      });
      setEditMontagemId(null);
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar montagem');
    }
  };

  const removerGrupoComponente = async (grupoId) => {
    try {
      await api.delete(`/api/composicoes/${grupoId}`);
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', 'Erro ao remover componente');
    }
  };

  // Resolve o item que será vinculado como opção: se o produto for adicionado
  // na unidade base mas possuir um registro de estoque em unidade fracional
  // (ex.: Dose), redireciona a opção para a unidade fracional. O desmembramento
  // é feito sob demanda na venda (conversão automática da unidade irmã).
  const resolverAlvoFracional = (item) => {
    // Em variações de venda (combo) a unidade escolhida é a que vale:
    // vincular "Garrafa" deve manter Garrafa, e não virar a Dose irmã.
    if (compItem?.isCombo) return item;
    const ehFracional = (u) => unidadesFracionais.includes(u);
    if (ehFracional(item.unit)) return item; // já é fracional
    const irmaoFracional = estoque.find(
      (e) =>
        e.productId === item.productId &&
        e.id !== item.id &&
        ehFracional(e.unit)
    );
    return irmaoFracional || item;
  };

  const adicionarOpcaoComponente = async (grupoId, estoqueOpcao) => {
    try {
      const alvo = resolverAlvoFracional(estoqueOpcao);
      const valorExtra = parseFloat(String(novaOpcaoValorExtra).replace(',', '.')) || 0;
      await api.post(`/api/composicoes/${grupoId}/opcoes`, {
        nome: alvo.name,
        valorExtra,
        estoqueId: alvo.id,
        exclusivo: novaOpcaoExclusiva,
        base: novaOpcaoBase,
        consomeQtd: parseInt(novaOpcaoConsumo, 10) || 1,
      });
      setOpcaoBusca('');
      setOpcaoGrupoId(null);
      setOpcaoItemSel(null);
      setNovaOpcaoValorExtra('0');
      setNovaOpcaoExclusiva(false);
      setNovaOpcaoBase(false);
      setNovaOpcaoConsumo('1');
      await carregarComposicoes(compItem.id);
      if (alvo.id !== estoqueOpcao.id) {
        Alert.alert(
          'Desmembramento automático',
          `"${estoqueOpcao.name}" foi vinculado na unidade fracional "${alvo.unit}". O desmembramento do estoque será feito automaticamente na venda.`
        );
      }
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao adicionar opção');
    }
  };

  // Regra de cobrança por componente específico (valorExtra da opção)
  const abrirEdicaoOpcaoValor = (opcao) => {
    setEditOpcaoId(opcao.id);
    setEditOpcaoValor(opcao.valorExtra != null ? String(opcao.valorExtra) : '0');
  };

  const salvarValorExtraOpcao = async (opcao) => {
    try {
      const valorExtra = parseFloat(String(editOpcaoValor).replace(',', '.')) || 0;
      await api.put(`/api/composicoes/opcoes/${opcao.id}`, { valorExtra });
      setEditOpcaoId(null);
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar valor adicional');
    }
  };

  const removerOpcaoComponente = async (opcaoId) => {
    try {
      await api.delete(`/api/composicoes/opcoes/${opcaoId}`);
      if (editOpcaoId === opcaoId) setEditOpcaoId(null);
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao remover opção');
    }
  };

  // ===== Combo (variação de venda) =====
  const abrirCombo = (item) => {
    setComboItem(item);
    setComboAtivo(!!item.isCombo);
    setComboNome(item.comboNome || item.unit || 'COMBO');
    setComboVisible(true);
  };

  const salvarCombo = async () => {
    if (!comboItem) return;
    setSavingCombo(true);
    try {
      await api.patch(`/api/estoque_prod/${comboItem.id}/combo`, {
        isCombo: comboAtivo,
        comboNome: comboAtivo ? comboNome.trim() || 'COMBO' : null,
      });
      Alert.alert(
        'Sucesso',
        comboAtivo
          ? 'Variação de venda ativada. O disponível passa a ser calculado pelos componentes.'
          : 'Variação de venda desativada.'
      );
      setComboVisible(false);
      carregarTudo();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar variação de venda');
    } finally {
      setSavingCombo(false);
    }
  };

  // Alterna a regra de quantidade por opção de um grupo (ex.: 2x Coco + 2x Maracujá)
  const alternarRegraQuantidade = async (grupo, campo) => {
    try {
      await api.put(`/api/composicoes/${grupo.id}`, {
        nome: grupo.nome,
        descricao: grupo.descricao || '',
        obrigatorio: grupo.obrigatorio,
        multiplo: campo === 'permiteQuantidade' ? true : grupo.multiplo,
        minOpcoes: grupo.minOpcoes || 1,
        maxOpcoes: grupo.maxOpcoes || 1,
        porcoesGratis: grupo.porcoesGratis || 0,
        valorAdicional: grupo.valorAdicional || 0,
        ordem: grupo.ordem || 0,
        permiteQuantidade:
          campo === 'permiteQuantidade' ? !grupo.permiteQuantidade : grupo.permiteQuantidade,
        exigeTotalExato:
          campo === 'exigeTotalExato' ? !grupo.exigeTotalExato : grupo.exigeTotalExato,
      });
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar regra do grupo');
    }
  };

  // Marca uma opção como exclusiva (ex.: Vibe 2L fecha o grupo sozinha)
  const alternarOpcaoExclusiva = async (opcao) => {
    try {
      await api.put(`/api/composicoes/opcoes/${opcao.id}`, { exclusivo: !opcao.exclusivo });
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar exclusividade');
    }
  };

  // Item base da variação: já vem selecionado no PDV e não pode ser removido
  const alternarOpcaoBase = async (opcao) => {
    try {
      await api.put(`/api/composicoes/opcoes/${opcao.id}`, { base: !opcao.base });
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar item base');
    }
  };

  const salvarConsumoOpcao = async (opcao, consomeQtd) => {
    try {
      await api.put(`/api/composicoes/opcoes/${opcao.id}`, { consomeQtd });
      await carregarComposicoes(compItem.id);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar consumo');
    }
  };

  const estoqueFiltrado = estoque.filter(
    (p) =>
      contemTexto(p.name, busca) ||
      p.id?.toString().includes(busca)
  );

  const itensEmFalta = estoque.filter((p) => estaEmFalta(p));

  const catalogoFiltrado = catalogo.filter((p) =>
    contemTexto(p.name, entradaBusca)
  );

  const opcoesEstoqueFiltradas = estoque
    .filter((p) => {
      if (!compItem || p.id === compItem.id) return false;
      return contemTexto(`${p.name} ${p.unit}`, opcaoBusca);
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.unit).localeCompare(String(b.unit)));

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.header}>
        <Appbar.BackAction onPress={() => navigation.goBack()} color="#fff" />
        <Appbar.Content title="Estoque" titleStyle={styles.headerTitle} />
      </Appbar.Header>

      <View style={styles.content}>
        <Searchbar
          placeholder="Buscar produto"
          onChangeText={setBusca}
          value={busca}
          style={styles.searchBar}
          iconColor="#fff"
          placeholderTextColor="#888"
          theme={{ colors: { text: '#fff' } }}
        />

        {isAdmin && (
          <Button
            mode="contained-tonal"
            icon="playlist-plus"
            onPress={() => setListasVisible(true)}
            style={styles.listasButton}
          >
            Listas de componentes
          </Button>
        )}

        <ScrollView style={styles.lista}>
          {loading && estoque.length === 0 ? (
            <ActivityIndicator style={{ marginTop: 24 }} color="#2196F3" />
          ) : (
            <>
              {itensEmFalta.length > 0 && (
                <Card style={styles.faltaCard}>
                  <Card.Content>
                    <View style={styles.faltaHeader}>
                      <Text style={styles.faltaTitulo}>⚠️ Falta no Estoque</Text>
                      <Chip style={styles.faltaBadge} textStyle={{ color: '#fff' }}>
                        {itensEmFalta.length}
                      </Chip>
                    </View>
                    {itensEmFalta.map((item) => (
                      <View key={`falta-${item.id}`} style={styles.faltaItem}>
                        <Text style={styles.faltaItemNome}>{item.name}</Text>
                        <Text style={styles.faltaItemQtd}>
                          {item.quantity} {item.unit}
                          {minimoMap[item.id] != null ? ` / ideal ${minimoMap[item.id]}` : ''}
                          {item.controlaMontante ? ` · montante ${Number((item.montanteMl || 0).toFixed(2))} ML` : ''}
                        </Text>
                      </View>
                    ))}
                  </Card.Content>
                </Card>
              )}

              {estoqueFiltrado.length === 0 ? (
                <Text style={styles.semDados}>Nenhum item no estoque</Text>
              ) : (
                <ListaPorCategoria
                  itens={estoqueFiltrado}
                  expandirTudo={busca.trim().length > 0}
                  renderItem={(produto) => {
                  const emFalta = estaEmFalta(produto);
                  const min = minimoMap[produto.id];
                  return (
                    <Card key={produto.id} style={styles.produtoCard}>
                      <Card.Content>
                        <View style={styles.produtoHeader}>
                          <View style={styles.produtoInfo}>
                            <Text style={styles.produtoNome}>{produto.name}</Text>
                            {produto.contabiliza === false && (
                              <Text style={styles.descartavelTag}>N · Descartável (não baixa estoque)</Text>
                            )}
                            {produto.category && (
                              <Text style={styles.produtoCategoria}>
                                {produto.category.name}
                              </Text>
                            )}
                          </View>
                          <Chip
                            mode="outlined"
                            icon={produto.isCombo ? 'package-variant-closed' : 'package-variant'}
                            style={[styles.estoqueChip, emFalta ? styles.estoqueBaixo : {}]}
                            textStyle={{ color: emFalta ? '#FF5722' : '#2196F3' }}
                          >
                            {produto.quantity} {produto.isCombo ? produto.comboNome || 'COMBO' : produto.unit}
                          </Chip>
                        </View>

                        {produto.isCombo && (
                          <Text style={styles.comboInfo}>
                            Variação de venda — disponível calculado pelos componentes
                          </Text>
                        )}

                        {min != null && (
                          <Text style={styles.idealTexto}>Quantidade ideal: {min}</Text>
                        )}

                        {produto.controlaMontante && (
                          <Text style={styles.comboInfo}>
                            Controlado por montante: {produto.montanteMl} ML
                          </Text>
                        )}

                        <Divider style={styles.divider} />

                        {isAdmin && (
                        <View style={styles.acoesRow}>
                          <Button
                            compact
                            mode="text"
                            icon="target"
                            textColor="#2196F3"
                            onPress={() => abrirMinimo(produto)}
                          >
                            Ideal
                          </Button>
                          {/* <Button
                            compact
                            mode="text"
                            icon="swap-horizontal"
                            textColor="#4CAF50"
                            onPress={() => abrirConversao(produto)}
                          >
                            Conversão
                          </Button> */}
                          <Button
                            compact
                            mode={produto.isCombo ? 'contained-tonal' : 'text'}
                            icon="package-variant-closed"
                            textColor={produto.isCombo ? '#CE93D8' : '#777'}
                            onPress={() => abrirCombo(produto)}
                          >
                            {produto.isCombo ? produto.comboNome || 'COMBO' : 'Variação'}
                          </Button>
                          <Button
                            compact
                            mode={produto.composicoes?.length ? 'contained-tonal' : 'text'}
                            icon={produto.composicoes?.length ? 'puzzle-check' : 'puzzle'}
                            textColor={produto.composicoes?.length ? '#FF9800' : '#777'}
                            onPress={() => abrirComponente(produto)}
                          >
                            {produto.composicoes?.length ? `Componente (${produto.composicoes.length})` : 'Componente'}
                          </Button>
                          {!produto.isCombo && (
                            <Button
                              compact
                              mode={produto.controlaMontante ? 'contained-tonal' : 'text'}
                              icon="water"
                              textColor={produto.controlaMontante ? '#4DD0E1' : '#777'}
                              onPress={() => alternarMontante(produto)}
                            >
                              Montante
                            </Button>
                          )}
                          <Button
                            compact
                            mode="text"
                            icon="pencil"
                            textColor="#90caf9"
                            onPress={() => abrirEdicao(produto)}
                          >
                            Editar
                          </Button>
                          <Button
                            compact
                            mode="text"
                            icon="delete"
                            textColor="#F44336"
                            onPress={() => abrirExclusao(produto)}
                          >
                            Excluir
                          </Button>
                        </View>
                        )}
                      </Card.Content>
                    </Card>
                  );
                  }}
                />
              )}
            </>
          )}
          <View style={{ height: 80 }} />
        </ScrollView>
      </View>

      {isAdmin && (
        <FAB
          style={[styles.fab, { bottom: 16 }]}
          icon="plus"
          label="Entrada"
          onPress={abrirEntrada}
        />
      )}

      <Portal>
        {/* ===== Modal: Entrada de estoque (sem preço) ===== */}
        <Modal
          visible={entradaVisible}
          onDismiss={() => setEntradaVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Dar Entrada no Estoque</Text>

            {entradaProduto ? (
              <Card style={styles.selecionadoCard}>
                <Card.Content style={styles.selecionadoContent}>
                  <Text style={styles.selecionadoNome}>{entradaProduto.name}</Text>
                  <IconButton
                    icon="close"
                    size={18}
                    iconColor="#FF5722"
                    onPress={() => setEntradaProduto(null)}
                  />
                </Card.Content>
              </Card>
            ) : (
              <Button
                mode="outlined"
                icon="magnify"
                textColor="#fff"
                style={styles.selecionarBtn}
                contentStyle={{ justifyContent: 'flex-start' }}
                onPress={() => {
                  setEntradaBusca('');
                  setEntradaPickerVisible(true);
                }}
              >
                Selecionar produto do catálogo
              </Button>
            )}

            {entradaProduto && (
              <View style={styles.estoqueUnidadesBox}>
                <Text style={styles.estoqueUnidadesTitulo}>Estoque atual por unidade</Text>
                {unidadesDisponiveisEntrada().map((unit) => (
                  <View key={unit} style={styles.estoqueUnidadeLinha}>
                    <Text style={styles.estoqueUnidadeNome}>{unit}</Text>
                    <Text style={styles.estoqueUnidadeQtd}>
                      {formatarQtd(qtdEstoqueNaUnidade(entradaProduto.id, unit))}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            <TextInput
              label="Quantidade *"
              value={entradaQuantidade}
              onChangeText={setEntradaQuantidade}
              mode="outlined"
              keyboardType="number-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />

            <Text style={styles.label}>Unidade *</Text>
            <SelectPesquisavel
              titulo="Unidade"
              value={entradaUnidade}
              options={unidadesDisponiveisEntrada().map((unit) => ({
                value: unit,
                label: entradaProduto
                  ? `${unit} \u2014 estoque: ${formatarQtd(qtdEstoqueNaUnidade(entradaProduto.id, unit))}`
                  : unit,
              }))}
              onChange={setEntradaUnidade}
            />

            <TextInput
              label="Valor de venda (R$)"
              value={entradaValor}
              onChangeText={setEntradaValor}
              mode="outlined"
              keyboardType="decimal-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />

            <TextInput
              label="Valor de custo (R$)"
              value={entradaCusto}
              onChangeText={setEntradaCusto}
              mode="outlined"
              keyboardType="decimal-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />

            <Text style={styles.dica}>
              Os valores vêm do cadastro do produto (por unidade, quando definido) e podem ser ajustados nesta entrada.
            </Text>

            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setEntradaVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                onPress={confirmarEntrada}
                loading={savingEntrada}
                disabled={savingEntrada}
                style={styles.modalButton}
              >
                Registrar
              </Button>
            </View>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Seleção de produto (entrada) ===== */}
        <Modal
          visible={entradaPickerVisible}
          onDismiss={() => setEntradaPickerVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <Text style={styles.modalTitle}>Selecionar produto</Text>
          <TextInput
            label="Filtrar produto"
            value={entradaBusca}
            onChangeText={setEntradaBusca}
            mode="outlined"
            autoFocus
            left={<TextInput.Icon icon="magnify" />}
            style={styles.input}
            theme={{ colors: { background: '#2a2a2a' } }}
          />
          <ScrollView style={styles.pickerLista} keyboardShouldPersistTaps="handled">
            {catalogoFiltrado.map((p) => (
              <Button
                key={p.id}
                mode="text"
                textColor="#fff"
                style={styles.pickerItem}
                contentStyle={{ justifyContent: 'flex-start' }}
                onPress={() => {
                  setEntradaProduto(p);
                  setEntradaUnidade(p.unit || 'un');
                  setEntradaPickerVisible(false);
                }}
              >
                {p.name}
              </Button>
            ))}
            {catalogoFiltrado.length === 0 && (
              <Text style={styles.semDados}>Nenhum produto encontrado</Text>
            )}
          </ScrollView>
          <Button
            mode="outlined"
            onPress={() => setEntradaPickerVisible(false)}
            style={styles.modalButton}
            textColor="#fff"
          >
            Fechar
          </Button>
        </Modal>

        {/* ===== Modal: Quantidade ideal ===== */}
        <Modal
          visible={minimoVisible}
          onDismiss={() => setMinimoVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Quantidade Ideal</Text>
            {minimoItem && (
              <Text style={styles.dica}>
                {minimoItem.name} — atual: {minimoItem.quantity} {minimoItem.unit}
              </Text>
            )}
            <TextInput
              label="Quantidade ideal (mínimo)"
              value={minimoValor}
              onChangeText={setMinimoValor}
              mode="outlined"
              keyboardType="decimal-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <Text style={styles.dica}>
              Ao ficar abaixo do ideal, o item entra na Lista de Compras. Deixe 0 ou vazio para remover.
            </Text>
            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setMinimoVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                onPress={salvarMinimo}
                loading={savingMinimo}
                disabled={savingMinimo}
                style={styles.modalButton}
              >
                Salvar
              </Button>
            </View>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Conversão manual ===== */}
        <Modal
          visible={convVisible}
          onDismiss={() => setConvVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Conversão Manual</Text>
            {convItem && (
              <Text style={styles.dica}>
                {convItem.name} — {convItem.quantity} {convItem.unit}
              </Text>
            )}
            <SegmentedButtons
              value={convModo}
              onValueChange={setConvModo}
              style={{ marginBottom: 12 }}
              buttons={[
                { value: 'base', label: 'Desmembrar' },
                { value: 'empacotar', label: 'Empacotar' },
                { value: 'dose', label: 'Porção' },
              ]}
            />
            <TextInput
              label={
                convModo === 'empacotar'
                  ? 'Qtd. de pacotes'
                  : convModo === 'base'
                  ? 'Qtd. a desmembrar'
                  : 'Qtd. de unidades a converter'
              }
              value={convQuantidade}
              onChangeText={setConvQuantidade}
              mode="outlined"
              keyboardType="number-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            {convModo === 'empacotar' && (
              <TextInput
                label="Unidade de destino (fardo, caixa...)"
                value={convUnidadeAlvo}
                onChangeText={setConvUnidadeAlvo}
                mode="outlined"
                style={styles.input}
                theme={{ colors: { background: '#2a2a2a' } }}
              />
            )}
            {convModo === 'dose' && (
              <>
                <TextInput
                  label="Unidade de destino (Dose, Taça...)"
                  value={convDoseUnidade}
                  onChangeText={setConvDoseUnidade}
                  mode="outlined"
                  style={styles.input}
                  theme={{ colors: { background: '#2a2a2a' } }}
                />
                <TextInput
                  label="Rendimento por unidade (ex: 9)"
                  value={convDoseRendimento}
                  onChangeText={setConvDoseRendimento}
                  mode="outlined"
                  keyboardType="decimal-pad"
                  style={styles.input}
                  theme={{ colors: { background: '#2a2a2a' } }}
                />
                <TextInput
                  label="Preço de venda da porção (opcional)"
                  value={convDoseValor}
                  onChangeText={setConvDoseValor}
                  mode="outlined"
                  keyboardType="decimal-pad"
                  style={styles.input}
                  theme={{ colors: { background: '#2a2a2a' } }}
                />
              </>
            )}
            <Text style={styles.dica}>
              {convModo === 'base'
                ? 'Transforma pacotes/fardos em unidades base.'
                : convModo === 'empacotar'
                ? 'Agrupa unidades base em pacotes/fardos.'
                : 'Transforma 1 unidade em várias porções (ex: 1 Garrafa → 9 Doses).'}
            </Text>
            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setConvVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                onPress={confirmarConversao}
                loading={savingConv}
                disabled={savingConv}
                style={styles.modalButton}
              >
                Converter
              </Button>
            </View>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Componente (composição) ===== */}
        <Modal
          visible={compVisible}
          onDismiss={() => setCompVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Componentes</Text>
            {compItem && (
              <Text style={styles.dica}>
                {compItem.name} — {compItem.unit || 'unidade'}
              </Text>
            )}

            {loadingComp ? (
              <ActivityIndicator style={{ marginVertical: 16 }} color="#2196F3" />
            ) : (
              composicoes.map((grupo) => {
                const aberto = !!gruposAbertos[grupo.id];
                return (
                <Card key={grupo.id} style={styles.grupoCard}>
                  <Card.Content>
                    <Pressable style={styles.grupoHeader} onPress={() => alternarGrupo(grupo.id)}>
                      <Icon source={aberto ? 'chevron-up' : 'chevron-down'} size={22} color="#ccc" />
                      <View style={styles.grupoTitulo}>
                        <Text style={styles.grupoNome}>
                          {grupo.nome}{grupo.obrigatorio ? ' (obrigatório)' : ''}
                        </Text>
                        <Text style={styles.grupoResumo}>
                          {(grupo.opcoes || []).length} opção(ões)
                        </Text>
                      </View>
                      {aberto && (
                        <>
                          <IconButton
                            icon="tune-variant"
                            size={18}
                            iconColor="#2196F3"
                            onPress={() =>
                              editMontagemId === grupo.id
                                ? setEditMontagemId(null)
                                : abrirEdicaoMontagem(grupo)
                            }
                          />
                          <IconButton
                            icon="delete"
                            size={18}
                            iconColor="#FF5722"
                            onPress={() => removerGrupoComponente(grupo.id)}
                          />
                        </>
                      )}
                    </Pressable>
                    {aberto && (
                    <View style={styles.grupoCorpo}>
                    {grupo.multiplo && grupo.valorAdicional > 0 && (
                      <Text style={styles.montagemInfo}>
                        Montagem: até {grupo.maxOpcoes} porções • {grupo.porcoesGratis} grátis • +R$ {formatarValor(grupo.valorAdicional)} por adicional
                      </Text>
                    )}
                    <View style={styles.regraChips}>
                      <Chip
                        compact
                        selected={!!grupo.permiteQuantidade}
                        onPress={() => alternarRegraQuantidade(grupo, 'permiteQuantidade')}
                        style={styles.regraChip}
                      >
                        Quantidade por opção
                      </Chip>
                      <Chip
                        compact
                        selected={!!grupo.exigeTotalExato}
                        onPress={() => alternarRegraQuantidade(grupo, 'exigeTotalExato')}
                        style={styles.regraChip}
                      >
                        Exigir {grupo.maxOpcoes} exatos
                      </Chip>
                    </View>
                    {editMontagemId === grupo.id && (
                      <View style={{ marginBottom: 8 }}>
                        <Chip
                          selected={montagemEdit.montagem}
                          onPress={() =>
                            setMontagemEdit((prev) => ({ ...prev, montagem: !prev.montagem }))
                          }
                          style={{ marginBottom: 8, alignSelf: 'flex-start' }}
                        >
                          Montagem (vários sabores)
                        </Chip>
                        {montagemEdit.montagem && (
                          <View>
                            <CampoComRotulo
                              label="Máximo de porções"
                              value={montagemEdit.maxOpcoes}
                              onChangeText={(v) => setMontagemEdit((prev) => ({ ...prev, maxOpcoes: v }))}
                              keyboardType="numeric"
                            />
                            <CampoComRotulo
                              label="Porções grátis"
                              value={montagemEdit.porcoesGratis}
                              onChangeText={(v) => setMontagemEdit((prev) => ({ ...prev, porcoesGratis: v }))}
                              keyboardType="numeric"
                            />
                            <CampoComRotulo
                              label="Valor por porção adicional (R$)"
                              value={montagemEdit.valorAdicional}
                              onChangeText={(v) => setMontagemEdit((prev) => ({ ...prev, valorAdicional: v }))}
                              keyboardType="numeric"
                            />
                          </View>
                        )}
                        <Button
                          compact
                          mode="contained-tonal"
                          icon="content-save"
                          onPress={() => salvarMontagemGrupo(grupo)}
                          style={{ marginTop: 4, alignSelf: 'flex-start' }}
                        >
                          Salvar montagem
                        </Button>
                      </View>
                    )}
                    {(grupo.opcoes || []).map((op) => (
                      <View key={op.id}>
                        <View style={styles.opcaoRow}>
                          <Text style={styles.opcaoTexto}>
                            • {op.nome}
                            {unidadeDaOpcao(op) ? ` (${unidadeDaOpcao(op)})` : ''}
                            {op.valorExtra ? ` (+R$ ${formatarValor(op.valorExtra)})` : ''}
                            {op.base ? ' • base' : ''}
                            {op.exclusivo ? ' • exclusiva' : ''}
                            {(op.consomeQtd || 1) > 1 ? ` • ocupa ${op.consomeQtd}` : ''}
                          </Text>
                          <View style={{ flexDirection: 'row' }}>
                            <IconButton
                              icon={op.base ? 'star' : 'star-outline'}
                              size={16}
                              iconColor={op.base ? '#FFD54F' : '#777'}
                              onPress={() => alternarOpcaoBase(op)}
                            />
                            <IconButton
                              icon={op.exclusivo ? 'lock' : 'lock-open-variant-outline'}
                              size={16}
                              iconColor={op.exclusivo ? '#CE93D8' : '#777'}
                              onPress={() => alternarOpcaoExclusiva(op)}
                            />
                            <IconButton
                              icon="currency-usd"
                              size={16}
                              iconColor="#4CAF50"
                              onPress={() =>
                                editOpcaoId === op.id ? setEditOpcaoId(null) : abrirEdicaoOpcaoValor(op)
                              }
                            />
                            <IconButton
                              icon="delete-outline"
                              size={16}
                              iconColor="#FF5722"
                              onPress={() => removerOpcaoComponente(op.id)}
                            />
                          </View>
                        </View>
                        {editOpcaoId === op.id && (
                          <View>
                            <View style={styles.opcaoEditRow}>
                              <CampoComRotulo
                                label="Valor adicional (R$)"
                                value={editOpcaoValor}
                                onChangeText={setEditOpcaoValor}
                                keyboardType="numeric"
                                style={{ flex: 1, marginBottom: 0 }}
                              />
                              <Button compact mode="contained-tonal" onPress={() => salvarValorExtraOpcao(op)}>
                                Salvar
                              </Button>
                            </View>
                            <View style={styles.opcaoEditRow}>
                              <Text style={styles.dica}>Ocupa da quota:</Text>
                              <IconButton
                                icon="minus"
                                size={16}
                                disabled={(op.consomeQtd || 1) <= 1}
                                onPress={() => salvarConsumoOpcao(op, (op.consomeQtd || 1) - 1)}
                              />
                              <Text style={styles.opcaoTexto}>{op.consomeQtd || 1}</Text>
                              <IconButton
                                icon="plus"
                                size={16}
                                onPress={() => salvarConsumoOpcao(op, (op.consomeQtd || 1) + 1)}
                              />
                            </View>
                          </View>
                        )}
                      </View>
                    ))}
                    <Button
                      compact
                      mode="text"
                      icon="plus"
                      textColor="#2196F3"
                      onPress={() => alternarFormOpcao(grupo.id)}
                    >
                      {opcaoGrupoId === grupo.id ? 'Cancelar nova opção' : 'Adicionar opção'}
                    </Button>
                    <Button
                      compact
                      mode="text"
                      icon="playlist-check"
                      textColor="#FF9800"
                      onPress={() => setImportGrupoId(grupo.id)}
                    >
                      Importar lista salva
                    </Button>
                    {opcaoGrupoId === grupo.id && (
                      <View style={styles.formOpcao}>
                        {!opcaoItemSel ? (
                          <>
                            <CampoComRotulo
                              label="1. Buscar item do estoque"
                              placeholder="Nome ou unidade (ex.: Vibe, Dose)"
                              value={opcaoBusca}
                              onChangeText={setOpcaoBusca}
                              autoCapitalize="none"
                              style={{ marginBottom: 8 }}
                            />
                            <View style={styles.opcaoResultados}>
                              {opcoesEstoqueFiltradas.slice(0, 15).map((e) => (
                                <Pressable
                                  key={e.id}
                                  style={styles.opcaoResultado}
                                  onPress={() => setOpcaoItemSel(e)}
                                >
                                  <Text style={styles.opcaoResultadoNome}>{e.name}</Text>
                                  <Text style={styles.opcaoResultadoSub}>
                                    {e.unit} • Estoque: {formatarQtd(e.quantity)}
                                  </Text>
                                </Pressable>
                              ))}
                              {opcoesEstoqueFiltradas.length === 0 && (
                                <Text style={styles.dica}>Nenhum item encontrado.</Text>
                              )}
                              {opcoesEstoqueFiltradas.length > 15 && (
                                <Text style={styles.dica}>
                                  Mostrando 15 de {opcoesEstoqueFiltradas.length}. Refine a busca.
                                </Text>
                              )}
                            </View>
                          </>
                        ) : (
                          <>
                            <Text style={styles.campoRotulo}>Item selecionado</Text>
                            <Card style={styles.selecionadoCard}>
                              <Card.Content style={styles.selecionadoContent}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.selecionadoNome}>{opcaoItemSel.name}</Text>
                                  <Text style={styles.opcaoResultadoSub}>
                                    {opcaoItemSel.unit} • Estoque: {formatarQtd(opcaoItemSel.quantity)}
                                  </Text>
                                </View>
                                <IconButton
                                  icon="close"
                                  size={18}
                                  iconColor="#FF5722"
                                  onPress={() => setOpcaoItemSel(null)}
                                />
                              </Card.Content>
                            </Card>
                            <CampoComRotulo
                              label="2. Valor adicional deste componente (R$)"
                              value={novaOpcaoValorExtra}
                              onChangeText={setNovaOpcaoValorExtra}
                              keyboardType="numeric"
                            />
                            <CampoComRotulo
                              label="Ocupa quanto da quota (ex.: 2L ocupa 4)"
                              value={novaOpcaoConsumo}
                              onChangeText={setNovaOpcaoConsumo}
                              keyboardType="numeric"
                            />
                            <View style={styles.regraChips}>
                              <Chip
                                compact
                                selected={novaOpcaoBase}
                                onPress={() => setNovaOpcaoBase(!novaOpcaoBase)}
                                style={styles.regraChip}
                              >
                                Item base (já incluso)
                              </Chip>
                              <Chip
                                compact
                                selected={novaOpcaoExclusiva}
                                onPress={() => setNovaOpcaoExclusiva(!novaOpcaoExclusiva)}
                                style={styles.regraChip}
                              >
                                Exclusiva (fecha o grupo)
                              </Chip>
                            </View>
                            <Button
                              mode="contained-tonal"
                              icon="check"
                              onPress={() => adicionarOpcaoComponente(grupo.id, opcaoItemSel)}
                            >
                              Adicionar opção
                            </Button>
                          </>
                        )}
                      </View>
                    )}
                    </View>
                    )}
                  </Card.Content>
                </Card>
                );
              })
            )}

            <Divider style={styles.divider} />
            {!novoCompAberto ? (
              <Button
                mode="contained-tonal"
                icon="plus"
                onPress={() => setNovoCompAberto(true)}
                style={{ marginBottom: 12 }}
              >
                Novo componente
              </Button>
            ) : (
              <View style={styles.formOpcao}>
                <Text style={styles.subTitulo}>Novo componente</Text>
                <CampoComRotulo
                  label="Nome do componente"
                  value={novaCompNome}
                  onChangeText={setNovaCompNome}
                />
                <View style={styles.regraChips}>
                  <Chip
                    selected={novaCompObrigatorio}
                    onPress={() => setNovaCompObrigatorio(!novaCompObrigatorio)}
                    style={styles.regraChip}
                  >
                    Obrigatório
                  </Chip>
                  <Chip
                    selected={novaCompMontagem}
                    onPress={() => setNovaCompMontagem(!novaCompMontagem)}
                    style={styles.regraChip}
                  >
                    Montagem (vários sabores)
                  </Chip>
                </View>
                {novaCompMontagem && (
                  <View>
                    <Text style={styles.dica}>
                      Cliente pode finalizar com 1 porção. As primeiras porções são grátis; cada porção além disso soma o valor adicional.
                    </Text>
                    <CampoComRotulo
                      label="Máximo de porções"
                      value={novaCompMaxPorcoes}
                      onChangeText={setNovaCompMaxPorcoes}
                      keyboardType="numeric"
                    />
                    <CampoComRotulo
                      label="Porções grátis"
                      value={novaCompGratis}
                      onChangeText={setNovaCompGratis}
                      keyboardType="numeric"
                    />
                    <CampoComRotulo
                      label="Valor por porção adicional (R$)"
                      value={novaCompAdicional}
                      onChangeText={setNovaCompAdicional}
                      keyboardType="numeric"
                    />
                  </View>
                )}
                <View style={styles.modalButtons}>
                  <Button
                    mode="outlined"
                    onPress={() => setNovoCompAberto(false)}
                    style={styles.modalButton}
                    textColor="#fff"
                  >
                    Cancelar
                  </Button>
                  <Button
                    mode="contained-tonal"
                    icon="plus"
                    onPress={adicionarGrupoComponente}
                    loading={savingComp}
                    disabled={savingComp}
                    style={styles.modalButton}
                  >
                    Adicionar
                  </Button>
                </View>
              </View>
            )}

            <Button
              mode="outlined"
              onPress={() => setCompVisible(false)}
              textColor="#fff"
            >
              Fechar
            </Button>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Variação de venda (combo) ===== */}
        <Modal
          visible={comboVisible}
          onDismiss={() => setComboVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Variação de Venda</Text>
            {comboItem && (
              <Text style={styles.dica}>
                {comboItem.name} — {comboItem.unit}
              </Text>
            )}
            <Chip
              selected={comboAtivo}
              onPress={() => setComboAtivo(!comboAtivo)}
              style={{ marginBottom: 12, alignSelf: 'flex-start' }}
            >
              Esta unidade é uma variação de venda
            </Chip>
            <Text style={styles.dica}>
              Ative quando a "unidade" na verdade for um conjunto vendido junto (ex.: Combo).
              O estoque deixa de ser próprio e passa a ser calculado pelos componentes:
              menor razão entre o estoque de cada grupo obrigatório e a quota exigida.
            </Text>
            {comboAtivo && (
              <TextInput
                label="Nome da variação (ex.: Combo)"
                value={comboNome}
                onChangeText={setComboNome}
                mode="outlined"
                style={styles.input}
                theme={{ colors: { background: '#2a2a2a' } }}
              />
            )}
            {comboAtivo && (
              <Text style={styles.dica}>
                Configure os grupos e as regras em "Componente": quantidade por opção,
                total exato e opções exclusivas (ex.: 2L bloqueia as latas).
              </Text>
            )}
            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setComboVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                onPress={salvarCombo}
                loading={savingCombo}
                disabled={savingCombo}
                style={styles.modalButton}
              >
                Salvar
              </Button>
            </View>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Editar item ===== */}
        <Modal
          visible={editVisible}
          onDismiss={() => setEditVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Editar Item</Text>
            <TextInput
              label="Nome"
              value={editForm.name}
              onChangeText={(t) => setEditForm({ ...editForm, name: t })}
              mode="outlined"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <TextInput
              label="Quantidade"
              value={editForm.quantity}
              onChangeText={(t) => setEditForm({ ...editForm, quantity: t })}
              mode="outlined"
              keyboardType="number-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <TextInput
              label="Unidade"
              value={editForm.unit}
              onChangeText={(t) => setEditForm({ ...editForm, unit: t })}
              mode="outlined"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <TextInput
              label="Preço de venda"
              value={editForm.value}
              onChangeText={(t) => setEditForm({ ...editForm, value: t })}
              mode="outlined"
              keyboardType="decimal-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <TextInput
              label="Preço de custo"
              value={editForm.valuecusto}
              onChangeText={(t) => setEditForm({ ...editForm, valuecusto: t })}
              mode="outlined"
              keyboardType="decimal-pad"
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <View style={styles.contabilizaRow}>
              <Text style={styles.contabilizaLabel}>Contabiliza no estoque?</Text>
              <SegmentedButtons
                value={editForm.contabiliza ? 'S' : 'N'}
                onValueChange={(v) => {
                  if (v === 'S') {
                    setEditForm({ ...editForm, contabiliza: true, followUpInicio: '', followUpFim: '' });
                  } else {
                    setEditForm({ ...editForm, contabiliza: false });
                    if (!editForm.followUpInicio) setFollowUpModalVisible(true);
                  }
                }}
                buttons={[
                  { value: 'S', label: 'S' },
                  { value: 'N', label: 'N' },
                ]}
                style={styles.contabilizaToggle}
              />
            </View>
            <Text style={styles.contabilizaHint}>
              {editForm.contabiliza
                ? 'Baixa estoque automaticamente'
                : editForm.followUpInicio
                  ? `Descartável — follow-up a partir de ${isoParaBR(editForm.followUpInicio)}, repetindo a cada ${Math.max(1, Math.round((Date.parse(editForm.followUpFim) - Date.parse(editForm.followUpInicio)) / 86400000))} dia(s)`
                  : 'Descartável — segue follow-up semanal'}
            </Text>
            {!editForm.contabiliza && (
              <Button mode="outlined" compact onPress={() => setFollowUpModalVisible(true)} textColor="#fff" style={{ marginBottom: 8 }}>
                {editForm.followUpInicio ? 'Alterar período do follow-up' : 'Definir período do follow-up'}
              </Button>
            )}
            <FollowUpPeriodoModal
              visible={followUpModalVisible}
              inicio={editForm.followUpInicio}
              fim={editForm.followUpFim}
              onConfirmar={({ inicio, fim }) => {
                setEditForm({ ...editForm, contabiliza: false, followUpInicio: inicio, followUpFim: fim });
                setFollowUpModalVisible(false);
              }}
              onCancelar={() => {
                if (!editForm.followUpInicio && editItem?.contabiliza !== false) {
                  setEditForm({ ...editForm, contabiliza: true });
                }
                setFollowUpModalVisible(false);
              }}
            />
            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setEditVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                onPress={salvarEdicao}
                loading={savingEdit}
                disabled={savingEdit}
                style={styles.modalButton}
              >
                Salvar
              </Button>
            </View>
          </ScrollView>
        </Modal>

        {/* ===== Modal: Excluir item (senha) ===== */}
        <Modal
          visible={deleteVisible}
          onDismiss={() => setDeleteVisible(false)}
          contentContainerStyle={styles.modal}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>Excluir Item</Text>
            {deleteItem && (
              <Text style={styles.dica}>
                Confirme sua senha para excluir "{deleteItem.name}". Esta ação não pode ser desfeita.
              </Text>
            )}
            <TextInput
              label="Sua senha"
              value={deletePassword}
              onChangeText={setDeletePassword}
              mode="outlined"
              secureTextEntry
              style={styles.input}
              theme={{ colors: { background: '#2a2a2a' } }}
            />
            <View style={styles.modalButtons}>
              <Button
                mode="outlined"
                onPress={() => setDeleteVisible(false)}
                style={styles.modalButton}
                textColor="#fff"
              >
                Cancelar
              </Button>
              <Button
                mode="contained"
                buttonColor="#F44336"
                onPress={confirmarExclusao}
                loading={deleteLoading}
                disabled={deleteLoading}
                style={styles.modalButton}
              >
                Excluir
              </Button>
            </View>
          </ScrollView>
        </Modal>
      </Portal>

      <ListasComponentesModal
        visible={listasVisible}
        onDismiss={() => setListasVisible(false)}
        estoque={estoque}
      />
      <ImportarListaModal
        visible={importGrupoId != null}
        onDismiss={() => setImportGrupoId(null)}
        composicaoId={importGrupoId}
        onImportado={() => carregarComposicoes(compItem.id)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    backgroundColor: '#1a1a1a',
  },
  headerTitle: {
    color: '#fff',
  },
  content: {
    flex: 1,
  },
  searchBar: {
    margin: 16,
    backgroundColor: '#1a1a1a',
  },
  listasButton: {
    marginHorizontal: 16,
    marginBottom: 12,
  },
  lista: {
    flex: 1,
    paddingHorizontal: 16,
  },
  semDados: {
    textAlign: 'center',
    marginTop: 20,
    color: '#aaa',
  },
  produtoCard: {
    marginBottom: 12,
    backgroundColor: '#1a1a1a',
  },
  produtoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  produtoInfo: {
    flex: 1,
  },
  produtoNome: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  produtoCategoria: {
    fontSize: 12,
    color: '#aaa',
    marginTop: 4,
  },
  produtoPrecos: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  precoItem: {
    flex: 1,
  },
  precoLabel: {
    fontSize: 10,
    color: '#aaa',
    marginBottom: 2,
  },
  precoCusto: {
    fontSize: 14,
    color: '#FF9800',
    fontWeight: 'bold',
  },
  precoVenda: {
    fontSize: 14,
    color: '#2196F3',
    fontWeight: 'bold',
  },
  precoLucro: {
    fontSize: 14,
    color: '#2196F3',
    fontWeight: 'bold',
  },
  produtoFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  estoqueChip: {
    backgroundColor: 'transparent',
    borderColor: '#2196F3',
  },
  estoqueBaixo: {
    borderColor: '#FF5722',
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    backgroundColor: '#2196F3',
  },
  modal: {
    backgroundColor: '#1a1a1a',
    padding: 20,
    margin: 20,
    borderRadius: 8,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#fff',
  },
  input: {
    marginBottom: 12,
  },
  contabilizaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  contabilizaLabel: {
    color: '#fff',
    fontSize: 14,
    flex: 1,
  },
  contabilizaToggle: {
    width: 120,
  },
  contabilizaHint: {
    color: '#999',
    fontSize: 12,
    marginTop: 4,
  },
  descartavelTag: {
    color: '#FF9800',
    fontSize: 12,
    fontWeight: 'bold',
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  modalButton: {
    flex: 1,
    marginHorizontal: 4,
  },
  deleteButton: {
    borderColor: '#FF5722',
  },
  faltaCard: {
    marginBottom: 16,
    backgroundColor: '#2a1414',
    borderColor: '#FF5722',
    borderWidth: 1,
  },
  faltaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  faltaTitulo: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#FF7043',
  },
  faltaBadge: {
    backgroundColor: '#FF5722',
  },
  faltaItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: '#3a2020',
  },
  faltaItemNome: {
    color: '#fff',
    flex: 1,
  },
  faltaItemQtd: {
    color: '#FF9800',
    fontWeight: 'bold',
  },
  idealTexto: {
    color: '#aaa',
    fontSize: 12,
    marginTop: 4,
  },
  divider: {
    marginVertical: 10,
    backgroundColor: '#333',
  },
  acoesRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    flexWrap: 'wrap',
  },
  selecionadoCard: {
    backgroundColor: '#14261a',
    marginBottom: 12,
  },
  selecionadoContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selecionadoNome: {
    color: '#fff',
    fontWeight: 'bold',
    flex: 1,
  },
  selecionarBtn: {
    marginBottom: 12,
    borderColor: '#555',
  },
  pickerLista: {
    marginBottom: 12,
    maxHeight: 300,
  },
  pickerItem: {
    alignItems: 'flex-start',
  },
  dica: {
    color: '#aaa',
    fontSize: 12,
    marginBottom: 12,
  },
  subTitulo: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  grupoCard: {
    backgroundColor: '#222',
    marginBottom: 10,
  },
  grupoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  grupoTitulo: {
    flex: 1,
  },
  grupoResumo: {
    color: '#999',
    fontSize: 12,
  },
  grupoCorpo: {
    marginTop: 8,
  },
  formOpcao: {
    marginTop: 8,
    marginBottom: 8,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#333',
    backgroundColor: '#1c1c1c',
  },
  campoRotuloWrap: {
    marginBottom: 12,
  },
  campoRotulo: {
    color: '#ddd',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
  },
  opcaoResultados: {
    marginBottom: 4,
  },
  opcaoResultado: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  opcaoResultadoNome: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  opcaoResultadoSub: {
    color: '#4CAF50',
    fontSize: 12,
    marginTop: 2,
  },
  estoqueUnidadesBox: {
    backgroundColor: '#222',
    borderRadius: 6,
    padding: 10,
    marginBottom: 12,
  },
  estoqueUnidadesTitulo: {
    color: '#aaa',
    fontSize: 12,
    marginBottom: 6,
  },
  estoqueUnidadeLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  estoqueUnidadeNome: {
    color: '#fff',
    fontSize: 13,
  },
  estoqueUnidadeQtd: {
    color: '#4CAF50',
    fontSize: 13,
    fontWeight: 'bold',
  },
  grupoNome: {
    color: '#fff',
    fontWeight: 'bold',
    flex: 1,
  },
  montagemInfo: {
    color: '#4CAF50',
    fontSize: 12,
    marginBottom: 4,
  },
  opcaoTexto: {
    color: '#ccc',
    fontSize: 13,
    marginVertical: 2,
    flex: 1,
  },
  opcaoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  opcaoEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  comboInfo: {
    color: '#CE93D8',
    fontSize: 12,
    marginTop: 4,
  },
  regraChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  regraChip: {
    marginRight: 6,
  },
});
