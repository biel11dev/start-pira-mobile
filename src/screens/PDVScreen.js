import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  StyleSheet,
  Alert,
  Image,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import * as ImagePicker from 'expo-image-picker';
import {
  Appbar,
  Card,
  TextInput,
  Button,
  Chip,
  Text,
  Divider,
  IconButton,
  Portal,
  Modal,
  ActivityIndicator,
  RadioButton,
  Checkbox,
} from 'react-native-paper';
import api from '../services/api';
import ScrollView from '../components/ScrollFormulario';
import { useAuth } from '../context/AuthContext';
import { formatarValor } from '../utils/format';
import { contemTexto } from '../utils/normalizarEntrada';

// Formas de pagamento padrão (usadas se a API não retornar nenhuma)
const FORMAS_PADRAO = [
  { id: 'f-din', nome: 'Dinheiro', valor: 'dinheiro' },
  { id: 'f-cart', nome: 'Cartão', valor: 'cartao' },
  { id: 'f-pix', nome: 'Pix', valor: 'pix_online', pointType: 'pix_online' },
  { id: 'f-vale', nome: 'Vale', valor: 'vale' },
  { id: 'f-fiado', nome: 'Fiado', valor: 'pendente' },
];

// Seletor de origens reutilizável (ADD / Vale / Prêmio).
// Cada linha: nome da origem (Picker) + valor. Permite adicionar/remover linhas.
function OrigemRows({ origens, setOrigens, origensDisponiveis }) {
  const add = () => setOrigens([...origens, { nome: '', valor: '' }]);
  const remove = (i) => {
    if (origens.length <= 1) return;
    setOrigens(origens.filter((_, idx) => idx !== i));
  };
  const change = (i, field, val) => {
    const u = origens.map((o, idx) => (idx === i ? { ...o, [field]: val } : o));
    setOrigens(u);
  };
  return (
    <View>
      {origens.map((o, i) => (
        <View key={i} style={styles.origemRow}>
          <View style={styles.origemPickerWrap}>
            <Picker
              selectedValue={o.nome}
              onValueChange={(v) => change(i, 'nome', v)}
              dropdownIconColor="#fff"
              style={styles.origemPicker}
            >
              <Picker.Item label="Origem..." value="" color="#999" />
              {(origensDisponiveis || []).map((od) => (
                <Picker.Item key={od.id || od.nome} label={od.nome} value={od.nome} />
              ))}
            </Picker>
          </View>
          <TextInput
            mode="outlined"
            dense
            keyboardType="numeric"
            placeholder="0,00"
            value={o.valor}
            onChangeText={(v) => change(i, 'valor', v)}
            style={styles.origemValorInput}
          />
          {origens.length > 1 && (
            <IconButton icon="close" size={18} iconColor="#ff6b6b" onPress={() => remove(i)} />
          )}
        </View>
      ))}
      <Button mode="text" icon="plus" onPress={add} textColor="#2196F3" compact>
        Adicionar origem
      </Button>
    </View>
  );
}


export default function PDVScreen({ navigation }) {
  const { user, requestSignOut } = useAuth();
  const [produtos, setProdutos] = useState([]);
  const [estoqueCompleto, setEstoqueCompleto] = useState([]);
  const [equivMap, setEquivMap] = useState({});
  const [selectedProductUnits, setSelectedProductUnits] = useState({});
  const [carrinho, setCarrinho] = useState([]);
  const [busca, setBusca] = useState('');
  const [loading, setLoading] = useState(false);

  const [formasPagamento, setFormasPagamento] = useState(FORMAS_PADRAO);
  const [clientes, setClientes] = useState([]);
  const [carregandoClientes, setCarregandoClientes] = useState(false);

  // Modal de checkout
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const checkoutScrollRef = useRef(null);
  const saqueSecaoYRef = useRef(0);
  const saquePendenteRef = useRef(null); // saque aguardando aprovação do Pix/máquina: { valor, obs, forma }
  const [formaSelecionada, setFormaSelecionada] = useState(null);
  const [dividirPagamento, setDividirPagamento] = useState(false);
  const [pagamentosDivididos, setPagamentosDivididos] = useState([{ formaId: '', valor: '' }, { formaId: '', valor: '' }]);
  const [valorRecebido, setValorRecebido] = useState('');
  const [senhaVale, setSenhaVale] = useState('');
  const [clienteFiadoId, setClienteFiadoId] = useState(null);
  const [comandaAbertaCliente, setComandaAbertaCliente] = useState(null); // { numero, total } do cliente escolhido
  const [fiadoDetalhe, setFiadoDetalhe] = useState(null); // cliente com compras/pagamentos do fiado
  const [comandasDetalhe, setComandasDetalhe] = useState(null); // { name, comandas, totalComandas }
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(null); // 'fiado' | 'comandas'
  const [clienteBusca, setClienteBusca] = useState('');
  const [descontoTipo, setDescontoTipo] = useState('VALOR'); // VALOR | PERCENTUAL
  const [descontoValor, setDescontoValor] = useState('');

  // Modal Pix
  const [pixVisible, setPixVisible] = useState(false);
  const [pixData, setPixData] = useState(null);
  const [pixStatus, setPixStatus] = useState('waiting');
  const pixPollRef = useRef(null);
  const pixOrderIdRef = useRef(null);
  const pixLabelRef = useRef(null);
  const pixVerificarTimerRef = useRef(null);
  const pixFinalizandoRef = useRef(false);
  const [pixPodeVerificar, setPixPodeVerificar] = useState(false); // libera a consulta manual após o prazo
  const [verificandoPix, setVerificandoPix] = useState(false);

  // Sub-módulos (abas): venda | comandas | saque
  const isAdmin = user?.permissions?.acessos === true;
  const [subTab, setSubTab] = useState('venda');

  // Máquina (Mercado Pago Point)
  const [pointVisible, setPointVisible] = useState(false);
  const [pointOrder, setPointOrder] = useState(null);
  const [pointStatus, setPointStatus] = useState('waiting');
  const pointPollRef = useRef(null);
  const pointOrderIdRef = useRef(null);

  // Comanda em pagamento (fluxo de fechamento de comanda)
  const [comandas, setComandas] = useState([]);
  const [loadingComandas, setLoadingComandas] = useState(false);
  const [comandaEmPagamento, setComandaEmPagamento] = useState(null);

  // Saque (troco via máquina)
  const [saqueValor, setSaqueValor] = useState('');
  const [saqueObs, setSaqueObs] = useState('');
  const [saqueDescontoTipo, setSaqueDescontoTipo] = useState('VALOR'); // VALOR | PERCENTUAL (desconto negociado na taxa)
  const [saqueDescontoValor, setSaqueDescontoValor] = useState('');
  const [saqueFormaId, setSaqueFormaId] = useState(null);
  const [taxaSaque, setTaxaSaque] = useState(30);
  const [savingSaque, setSavingSaque] = useState(false);

  // Origens (compartilhado por ADD / Vale / Prêmio / Config)
  const [origensDisponiveis, setOrigensDisponiveis] = useState([]);
  const [origemSaldos, setOrigemSaldos] = useState([]);

  // ADD (adicionar dinheiro ao caixa)
  const [addValorTotal, setAddValorTotal] = useState('');
  const [addOrigens, setAddOrigens] = useState([{ nome: '', valor: '' }]);
  const [addObs, setAddObs] = useState('');
  const [savingAdd, setSavingAdd] = useState(false);

  // Vale (retirada do caixa)
  const [valeValorTotal, setValeValorTotal] = useState('');
  const [valeOrigens, setValeOrigens] = useState([{ nome: '', valor: '' }]);
  const [valeObs, setValeObs] = useState('');
  const [savingVale, setSavingVale] = useState(false);

  // Prêmio (registro de prêmio com comprovantes)
  const [premioStep, setPremioStep] = useState(1);
  const [premioImagem1, setPremioImagem1] = useState(null);
  const [premioImagem2, setPremioImagem2] = useState(null);
  const [premioValor, setPremioValor] = useState('');
  const [premioOrigens, setPremioOrigens] = useState([{ nome: '', valor: '' }]);
  const [premioObs, setPremioObs] = useState('');
  const [savingPremio, setSavingPremio] = useState(false);

  // Composição (produtos dose / com componentes)
  const [compModalProduct, setCompModalProduct] = useState(null);
  const [compSelections, setCompSelections] = useState({}); // { composicaoId: [opcaoId, ...] }
  const [compDestino, setCompDestino] = useState('carrinho'); // carrinho | comanda

  // Inclusão de itens direto em uma comanda aberta
  const [comandaAdd, setComandaAdd] = useState(null); // { ...comanda, clienteNome }
  const [comandaAddCarrinho, setComandaAddCarrinho] = useState([]);
  const [comandaAddBusca, setComandaAddBusca] = useState('');
  const [savingComandaAdd, setSavingComandaAdd] = useState(false);

  // Cadastro rápido de cliente (fiado/comanda)
  const [novoClienteNome, setNovoClienteNome] = useState('');
  const [savingCliente, setSavingCliente] = useState(false);

  // Venda conjunta (Compra + Saque na mesma venda)
  const [saqueVendaValor, setSaqueVendaValor] = useState('');

  // Config. Venda
  const [configTab, setConfigTab] = useState('cupons'); // cupons | taxas | limites | formas | saque | origens
  const [cupons, setCupons] = useState([]);
  const [novoCupom, setNovoCupom] = useState({ codigo: '', tipo: 'PERCENTUAL', valor: '', validoAte: '', limiteUso: '' });
  const [taxas, setTaxas] = useState([]);
  const [novaTaxa, setNovaTaxa] = useState({ nome: '', tipo: 'PERCENTUAL', valor: '' });
  const [configLimites, setConfigLimites] = useState([]);
  const [limiteEdits, setLimiteEdits] = useState({});
  const [formasConfig, setFormasConfig] = useState([]);
  const [pointConfig, setPointConfig] = useState(null);
  const [pointTerminals, setPointTerminals] = useState([]);
  const [loadingPointTerminals, setLoadingPointTerminals] = useState(false);
  const [savingPointConfig, setSavingPointConfig] = useState(false);
  const [novaFormaNome, setNovaFormaNome] = useState('');
  const [taxaFormaEdits, setTaxaFormaEdits] = useState({}); // id da forma -> texto da taxa (%)
  const [taxaSaqueInput, setTaxaSaqueInput] = useState('');
  const [savingTaxaSaque, setSavingTaxaSaque] = useState(false);
  const [novaOrigemNome, setNovaOrigemNome] = useState('');
  // Origem: movimentação manual
  const [origemMovNome, setOrigemMovNome] = useState('');
  const [origemMovTipo, setOrigemMovTipo] = useState('ENTRADA');
  const [origemMovValor, setOrigemMovValor] = useState('');
  const [origemMovDesc, setOrigemMovDesc] = useState('');
  // Origem: transferência
  const [transfFrom, setTransfFrom] = useState('');
  const [transfTo, setTransfTo] = useState('');
  const [transfValor, setTransfValor] = useState('');
  const [transfDesc, setTransfDesc] = useState('');

  // Caixa (sub-caixa diário do PDV)
  const [caixaSubTab, setCaixaSubTab] = useState('atual'); // atual | historico | gastosbar | origens
  const [caixaAtual, setCaixaAtual] = useState(null);
  const [caixaHistorico, setCaixaHistorico] = useState([]);
  const [loadingCaixa, setLoadingCaixa] = useState(false);
  const [abrirCaixaVisible, setAbrirCaixaVisible] = useState(false);
  const [fecharCaixaVisible, setFecharCaixaVisible] = useState(false);
  const [caixaSaldoInicial, setCaixaSaldoInicial] = useState('');
  const [caixaObsAbrir, setCaixaObsAbrir] = useState('');
  const [caixaOrigemBAG, setCaixaOrigemBAG] = useState('');
  const [caixaOrigemMAQUINA, setCaixaOrigemMAQUINA] = useState('');
  const [caixaObsFechar, setCaixaObsFechar] = useState('');
  const [savingCaixa, setSavingCaixa] = useState(false);
  // Gastos Bar
  const [gastosBarSemanas, setGastosBarSemanas] = useState([]);
  const [gastosBarResumo, setGastosBarResumo] = useState([]);
  const [gastosBarView, setGastosBarView] = useState('semanas'); // semanas | funcionarios
  const [loadingGastosBar, setLoadingGastosBar] = useState(false);
  const [gastosBarFiltroDataInicio, setGastosBarFiltroDataInicio] = useState('');
  const [gastosBarFiltroDataFim, setGastosBarFiltroDataFim] = useState('');
  const [gastosBarFiltroTipo, setGastosBarFiltroTipo] = useState('todos'); // todos | PRODUTO | VALE | DESCONTO | PREMIO
  const [gastosBarPremios, setGastosBarPremios] = useState([]); // prêmios por semana (sem vínculo com funcionário)
  const [comprovantes, setComprovantes] = useState(null); // { premio, loading, imagem1, imagem2 }
  // Origem histórico (visão dentro do Caixa)
  const [origemHistoricoNome, setOrigemHistoricoNome] = useState(null);
  const [origemHistoricoMovs, setOrigemHistoricoMovs] = useState([]);
  const [loadingOrigemHistorico, setLoadingOrigemHistorico] = useState(false);

  // Pedidos
  const [pedidosTab, setPedidosTab] = useState('historico'); // historico | online
  const [ultimosPedidos, setUltimosPedidos] = useState([]);
  const [pedidosDataInicio, setPedidosDataInicio] = useState('');
  const [pedidosDataFim, setPedidosDataFim] = useState('');
  const [loadingPedidos, setLoadingPedidos] = useState(false);
  const [pedidosOnline, setPedidosOnline] = useState([]);
  const [onlineStatusFiltro, setOnlineStatusFiltro] = useState('');
  const [loadingOnline, setLoadingOnline] = useState(false);
  const [carregandoProdutos, setCarregandoProdutos] = useState(true);
  const [carregandoConfig, setCarregandoConfig] = useState({}); // cupons | taxas | limites | formas
  const [atualizandoStatusId, setAtualizandoStatusId] = useState(null);

  useEffect(() => {
    carregarProdutos();
    carregarEquivalencias();
    carregarFormasPagamento();
    carregarTaxaSaque();
    return () => {
      if (pixPollRef.current) clearInterval(pixPollRef.current);
      if (pixVerificarTimerRef.current) clearTimeout(pixVerificarTimerRef.current);
      if (pointPollRef.current) clearInterval(pointPollRef.current);
    };
  }, []);

  const carregarEquivalencias = async () => {
    try {
      const res = await api.get('/api/unit-equivalences');
      const mapa = {};
      (res.data || []).forEach((e) => { mapa[e.unitName] = e; });
      setEquivMap(mapa);
    } catch (error) {
      console.log('Erro ao carregar equivalências de unidade');
    }
  };

  const carregarProdutos = async () => {
    setCarregandoProdutos(true);
    try {
      const response = await api.get('/api/estoque_prod');
      // Lista completa (todas as unidades) usada para checar conversão de composição.
      setEstoqueCompleto(response.data || []);
      // Uma linha por produto+unidade. Um item pode ser componente de combo e
      // continuar vendível avulso — quem decide é o `mostrarPdv` do cadastro.
      const lista = (response.data || []).filter(
        (p) =>
          p.mostrarPdv !== false &&
          !((p.product?.pdvHiddenUnits || []).includes(p.unit))
      );
      setProdutos(lista);
    } catch (error) {
      console.error('Erro ao carregar produtos:', error);
      Alert.alert('Erro', 'Não foi possível carregar os produtos');
    } finally {
      setCarregandoProdutos(false);
    }
  };

  const carregarFormasPagamento = async () => {
    try {
      const res = await api.get('/api/pdv-formas-pagamento');
      const ativas = (res.data || []).filter((f) => f.ativo !== false);
      if (ativas.length > 0) setFormasPagamento(ativas);
    } catch (error) {
      // Mantém as formas padrão
      console.log('Usando formas de pagamento padrão');
    }
  };

  const carregarClientes = async () => {
    setCarregandoClientes(true);
    try {
      const res = await api.get('/api/clients');
      setClientes(res.data || []);
    } catch (error) {
      console.error('Erro ao carregar clientes:', error);
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar a lista de clientes');
    } finally {
      setCarregandoClientes(false);
    }
  };

  const carregarTaxaSaque = async () => {
    try {
      const res = await api.get('/api/pdv-saque/config');
      if (res.data?.taxa != null) setTaxaSaque(parseFloat(res.data.taxa));
    } catch (error) {
      console.log('Usando taxa de saque padrão (30%)');
    }
  };

  const carregarComandas = async () => {
    setLoadingComandas(true);
    try {
      const res = await api.get('/api/pdv-comandas-pendentes');
      setComandas(res.data || []);
    } catch (error) {
      console.error('Erro ao carregar comandas:', error);
      Alert.alert('Erro', 'Não foi possível carregar as comandas');
    } finally {
      setLoadingComandas(false);
    }
  };

  // ---- Origens (compartilhado) ----
  const carregarOrigens = async () => {
    try {
      const res = await api.get('/api/pdv-origens');
      setOrigensDisponiveis(res.data || []);
    } catch (error) {
      console.log('Erro ao carregar origens');
    }
  };

  const carregarOrigemSaldos = async () => {
    try {
      let res = await api.get('/api/pdv-origem-saldo');
      if ((res.data || []).length === 0) {
        await api.post('/api/pdv-origem-saldo/init');
        res = await api.get('/api/pdv-origem-saldo');
      }
      setOrigemSaldos(res.data || []);
    } catch (error) {
      console.log('Erro ao carregar saldos de origem');
    }
  };

  const somaOrigens = (arr) =>
    (arr || []).reduce((s, o) => s + (parseFloat(o.valor) || 0), 0);

  // ---- ADD (adicionar dinheiro ao caixa) ----
  const confirmarAdd = async () => {
    const valorTotal = parseFloat(addValorTotal);
    if (!valorTotal || valorTotal <= 0) {
      Alert.alert('Atenção', 'Informe o valor total');
      return;
    }
    const preenchidas = addOrigens.filter((o) => o.nome && parseFloat(o.valor) > 0);
    if (preenchidas.length === 0) {
      Alert.alert('Atenção', 'Informe pelo menos uma origem');
      return;
    }
    if (Math.abs(somaOrigens(preenchidas) - valorTotal) > 0.01) {
      Alert.alert(
        'Atenção',
        `A soma das origens (R$ ${formatarValor(somaOrigens(preenchidas))}) deve ser igual ao total (R$ ${formatarValor(valorTotal)})`
      );
      return;
    }
    setSavingAdd(true);
    try {
      await api.post('/api/pdv-caixa-movimento', {
        tipo: 'ADD',
        valor: valorTotal,
        origens: preenchidas.map((o) => ({ nome: o.nome, valor: parseFloat(o.valor) })),
        observacao: addObs || null,
      });
      Alert.alert('Sucesso', 'Valor adicionado ao caixa!');
      setAddValorTotal('');
      setAddOrigens([{ nome: '', valor: '' }]);
      setAddObs('');
      carregarOrigemSaldos();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao adicionar valor');
    } finally {
      setSavingAdd(false);
    }
  };

  // ---- Vale (retirada do caixa) ----
  const confirmarVale = async () => {
    const valorTotal = parseFloat(valeValorTotal);
    if (!valorTotal || valorTotal <= 0) {
      Alert.alert('Atenção', 'Informe o valor do vale');
      return;
    }
    const preenchidas = valeOrigens.filter((o) => o.nome && parseFloat(o.valor) > 0);
    if (preenchidas.length > 0 && Math.abs(somaOrigens(preenchidas) - valorTotal) > 0.01) {
      Alert.alert(
        'Atenção',
        `A soma dos destinos (R$ ${formatarValor(somaOrigens(preenchidas))}) deve ser igual ao valor total (R$ ${formatarValor(valorTotal)})`
      );
      return;
    }
    setSavingVale(true);
    try {
      const res = await api.post('/api/pdv-caixa-vale', {
        valor: valorTotal,
        origens: preenchidas.map((o) => ({ nome: o.nome, valor: parseFloat(o.valor) })),
        observacao: valeObs || null,
      });
      let msg = 'Vale registrado!';
      if (res.data?.isAdmin && res.data?.despesaPessoal) msg += ' Despesa criada no módulo Pessoal.';
      if (res.data?.gastoBar) msg += ' Lançado em Gastos Bar.';
      Alert.alert('Sucesso', msg);
      setValeValorTotal('');
      setValeOrigens([{ nome: '', valor: '' }]);
      setValeObs('');
      carregarOrigemSaldos();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao registrar vale');
    } finally {
      setSavingVale(false);
    }
  };

  // ---- Prêmio ----
  const escolherImagemPremio = async (setImage, source = 'galeria') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permissão', 'Permita o acesso à câmera para tirar a foto.');
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          quality: 0.6,
          base64: true,
        });
        if (result.canceled) return;
        const asset = result.assets[0];
        if (!asset?.base64) {
          Alert.alert('Erro', 'Não foi possível ler a imagem');
          return;
        }
        setImage(`data:image/jpeg;base64,${asset.base64}`);
        return;
      }
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permissão', 'Permita o acesso às fotos para anexar o comprovante.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.6,
        base64: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset?.base64) {
        Alert.alert('Erro', 'Não foi possível ler a imagem');
        return;
      }
      setImage(`data:image/jpeg;base64,${asset.base64}`);
    } catch (error) {
      Alert.alert('Erro', 'Falha ao selecionar imagem');
    }
  };

  // Pergunta a origem da imagem (câmera ou galeria) antes de anexar
  const anexarImagemPremio = (setImage) => {
    Alert.alert('Comprovante', 'Escolha a origem da imagem', [
      { text: 'Câmera', onPress: () => escolherImagemPremio(setImage, 'camera') },
      { text: 'Galeria', onPress: () => escolherImagemPremio(setImage, 'galeria') },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  };

  const premioAvancar = (toStep) => {
    if (toStep === 2 && !premioImagem1) {
      Alert.alert('Atenção', 'Anexe a imagem de comprovação do ganho');
      return;
    }
    if (toStep === 3) {
      if (!premioImagem2) {
        Alert.alert('Atenção', 'Anexe a imagem de comprovação da baixa');
        return;
      }
      const v = parseFloat(premioValor);
      if (!v || v <= 0) {
        Alert.alert('Atenção', 'Informe o valor do prêmio');
        return;
      }
      const preenchidas = premioOrigens.filter((o) => o.nome && parseFloat(o.valor) > 0);
      if (preenchidas.length > 0 && Math.abs(somaOrigens(preenchidas) - v) > 0.01) {
        Alert.alert('Atenção', 'A soma das origens deve ser igual ao valor do prêmio');
        return;
      }
    }
    setPremioStep(toStep);
  };

  const confirmarPremio = async () => {
    setSavingPremio(true);
    try {
      const preenchidas = premioOrigens.filter((o) => o.nome && parseFloat(o.valor) > 0);
      await api.post('/api/pdv-premio', {
        imagem1: premioImagem1,
        imagem2: premioImagem2,
        valor: parseFloat(premioValor),
        origens: preenchidas.map((o) => ({ nome: o.nome, valor: parseFloat(o.valor) })),
        observacao: premioObs || null,
      });
      Alert.alert('Sucesso', 'Prêmio registrado!');
      setPremioStep(1);
      setPremioImagem1(null);
      setPremioImagem2(null);
      setPremioValor('');
      setPremioOrigens([{ nome: '', valor: '' }]);
      setPremioObs('');
      carregarOrigemSaldos();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao registrar prêmio');
    } finally {
      setSavingPremio(false);
    }
  };

  // ---- Config. Venda ----
  const marcarCarregandoConfig = (chave, valor) =>
    setCarregandoConfig((prev) => ({ ...prev, [chave]: valor }));
  const carregarCupons = async () => {
    marcarCarregandoConfig('cupons', true);
    try {
      const r = await api.get('/api/pdv-cupons');
      setCupons(r.data || []);
    } catch (e) { /* silencioso */ } finally { marcarCarregandoConfig('cupons', false); }
  };
  const carregarTaxas = async () => {
    marcarCarregandoConfig('taxas', true);
    try {
      const r = await api.get('/api/pdv-taxas');
      setTaxas(r.data || []);
    } catch (e) { /* silencioso */ } finally { marcarCarregandoConfig('taxas', false); }
  };
  const carregarConfigLimites = async () => {
    marcarCarregandoConfig('limites', true);
    try {
      let r = await api.get('/api/pdv-config');
      if ((r.data || []).length === 0) {
        await api.post('/api/pdv-config/init');
        r = await api.get('/api/pdv-config');
      }
      setConfigLimites(r.data || []);
    } catch (e) { /* silencioso */ } finally { marcarCarregandoConfig('limites', false); }
  };
  const carregarFormasConfig = async () => {
    marcarCarregandoConfig('formas', true);
    try {
      const r = await api.get('/api/pdv-formas-pagamento');
      setFormasConfig(r.data || []);
    } catch (e) { /* silencioso */ }
    try {
      const c = await api.get('/api/point/config');
      setPointConfig(c.data || null);
    } catch (e) { setPointConfig(null); }
    marcarCarregandoConfig('formas', false);
  };

  const togglePointForma = async (id, campo, valor) => {
    try {
      await api.put(`/api/pdv-formas-pagamento/${id}`, { [campo]: valor });
      carregarFormasConfig();
      carregarFormasPagamento();
    } catch (e) {
      Alert.alert('Erro', 'Erro ao atualizar integração da maquininha');
    }
  };

  // Taxa (%) da maquininha/Pix descontada do valor da venda nesta forma
  const salvarTaxaForma = async (f) => {
    const texto = taxaFormaEdits[f.id];
    if (texto === undefined) return;
    const limpar = () => setTaxaFormaEdits(({ [f.id]: _ignorado, ...resto }) => resto);
    const perc = numero(texto);
    if (String(texto).trim() === '' || perc < 0 || perc > 100) {
      Alert.alert('Atenção', 'Taxa inválida. Informe um percentual entre 0 e 100.');
      limpar();
      return;
    }
    if (perc === (f.taxaPercentual || 0)) {
      limpar();
      return;
    }
    try {
      await api.put(`/api/pdv-formas-pagamento/${f.id}`, { taxaPercentual: perc });
      limpar();
      carregarFormasConfig();
      carregarFormasPagamento();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar a taxa');
      limpar();
    }
  };

  // ---- Maquininha (Mercado Pago Point): busca/seleção de terminal ----
  const buscarMaquininhas = async () => {
    setLoadingPointTerminals(true);
    try {
      const res = await api.get('/api/point/terminals');
      setPointTerminals(res.data?.terminals || []);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao listar maquininhas');
    } finally {
      setLoadingPointTerminals(false);
    }
  };

  const verificarIntegracaoMp = async () => {
    try {
      const { data } = await api.get('/api/point/diagnostico');
      if (!data || typeof data !== 'object' || !Array.isArray(data.problemas)) {
        Alert.alert(
          'Integração Mercado Pago',
          'A API em uso não respondeu ao diagnóstico. Faça o deploy da versão mais recente da API e tente novamente.'
        );
        return;
      }
      const linhas = data.problemas.length
        ? data.problemas.map((p) => `• ${p}`)
        : ['Tudo certo com a integração.'];
      if (data.nomesParecidos?.length) {
        linhas.push(`\nVariáveis com nome parecido encontradas: ${data.nomesParecidos.join(', ')}`);
      }
      if (data.tipoCredencial) linhas.push(`\nCredencial: ${data.tipoCredencial}`);
      linhas.push(`\nCadastre este webhook no Mercado Pago:\n${data.webhookUrlEsperada}`);
      Alert.alert('Integração Mercado Pago', linhas.join('\n'));
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível verificar a integração');
    }
  };

  const salvarPointConfig = async (patch) => {
    setSavingPointConfig(true);
    try {
      const res = await api.put('/api/point/config', patch);
      setPointConfig(res.data || null);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar configuração da maquininha');
    } finally {
      setSavingPointConfig(false);
    }
  };

  const setPointTerminalMode = async (terminalId, mode) => {
    try {
      await api.post('/api/point/terminals/mode', { terminalId, mode });
      Alert.alert('Sucesso', `Modo do terminal alterado para ${mode}.`);
      buscarMaquininhas();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao alterar modo do terminal');
    }
  };

  const criarCupom = async () => {
    if (!novoCupom.codigo || !novoCupom.valor) {
      Alert.alert('Atenção', 'Código e valor são obrigatórios');
      return;
    }
    try {
      await api.post('/api/pdv-cupons', {
        ...novoCupom,
        valor: parseFloat(novoCupom.valor),
        limiteUso: novoCupom.limiteUso ? parseInt(novoCupom.limiteUso, 10) : null,
        validoAte: novoCupom.validoAte || null,
      });
      setNovoCupom({ codigo: '', tipo: 'PERCENTUAL', valor: '', validoAte: '', limiteUso: '' });
      carregarCupons();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao criar cupom');
    }
  };
  const toggleCupom = async (id, ativo) => {
    try { await api.put(`/api/pdv-cupons/${id}`, { ativo: !ativo }); carregarCupons(); } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao atualizar cupom');
    }
  };
  const excluirCupom = async (id) => {
    try { await api.delete(`/api/pdv-cupons/${id}`); carregarCupons(); } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao excluir cupom');
    }
  };

  const criarTaxa = async () => {
    if (!novaTaxa.nome || !novaTaxa.valor) {
      Alert.alert('Atenção', 'Nome e valor são obrigatórios');
      return;
    }
    try {
      await api.post('/api/pdv-taxas', { ...novaTaxa, valor: parseFloat(novaTaxa.valor) });
      setNovaTaxa({ nome: '', tipo: 'PERCENTUAL', valor: '' });
      carregarTaxas();
    } catch (error) {
      Alert.alert('Erro', 'Erro ao criar taxa');
    }
  };
  const toggleTaxa = async (id, ativo) => {
    try { await api.put(`/api/pdv-taxas/${id}`, { ativo: !ativo }); carregarTaxas(); } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao atualizar taxa');
    }
  };
  const excluirTaxa = async (id) => {
    try { await api.delete(`/api/pdv-taxas/${id}`); carregarTaxas(); } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao excluir taxa');
    }
  };

  const salvarLimite = async (chave, valor, descricao) => {
    try {
      await api.put(`/api/pdv-config/${chave}`, { valor, descricao });
      carregarConfigLimites();
      Alert.alert('Sucesso', 'Configuração salva');
    } catch (e) {
      Alert.alert('Erro', 'Erro ao salvar configuração');
    }
  };

  const criarFormaConfig = async () => {
    if (!novaFormaNome.trim()) return;
    try {
      await api.post('/api/pdv-formas-pagamento', { nome: novaFormaNome.trim() });
      setNovaFormaNome('');
      carregarFormasConfig();
      carregarFormasPagamento();
    } catch (e) {
      Alert.alert('Erro', 'Erro ao criar forma de pagamento');
    }
  };
  const toggleFormaConfig = async (id, ativo) => {
    try {
      await api.put(`/api/pdv-formas-pagamento/${id}`, { ativo: !ativo });
      carregarFormasConfig();
      carregarFormasPagamento();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao atualizar forma de pagamento');
    }
  };
  const excluirFormaConfig = async (id) => {
    try {
      await api.delete(`/api/pdv-formas-pagamento/${id}`);
      carregarFormasConfig();
      carregarFormasPagamento();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao excluir forma de pagamento');
    }
  };

  const salvarTaxaSaque = async () => {
    const taxa = parseFloat(taxaSaqueInput);
    if (isNaN(taxa) || taxa < 0 || taxa > 100) {
      Alert.alert('Atenção', 'Taxa inválida. Informe um valor entre 0 e 100.');
      return;
    }
    setSavingTaxaSaque(true);
    try {
      const r = await api.put('/api/pdv-saque/config', { taxa });
      setTaxaSaque(r.data?.taxa ?? taxa);
      setTaxaSaqueInput('');
      Alert.alert('Sucesso', `Taxa atualizada para ${r.data?.taxa ?? taxa}%`);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao salvar taxa');
    } finally {
      setSavingTaxaSaque(false);
    }
  };

  const criarOrigem = async () => {
    if (!novaOrigemNome.trim()) return;
    try {
      await api.post('/api/pdv-origens', { nome: novaOrigemNome.trim() });
      setNovaOrigemNome('');
      carregarOrigens();
      carregarOrigemSaldos();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao criar origem');
    }
  };
  const excluirOrigem = async (id) => {
    try {
      await api.delete(`/api/pdv-origens/${id}`);
      carregarOrigens();
      carregarOrigemSaldos();
    } catch (e) {
      Alert.alert('Erro', 'Erro ao excluir origem');
    }
  };

  const origemMovimentar = async () => {
    if (!origemMovNome) {
      Alert.alert('Atenção', 'Selecione a origem');
      return;
    }
    const v = parseFloat(origemMovValor);
    if (!v || v <= 0) {
      Alert.alert('Atenção', 'Informe um valor válido');
      return;
    }
    try {
      await api.post(`/api/pdv-origem-saldo/${encodeURIComponent(origemMovNome)}/movimentar`, {
        tipo: origemMovTipo,
        valor: v,
        descricao: origemMovDesc,
      });
      await carregarOrigemSaldos();
      setOrigemMovValor('');
      setOrigemMovDesc('');
      Alert.alert('Sucesso', 'Movimentação registrada');
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao movimentar origem');
    }
  };

  const origemTransferir = async () => {
    if (!transfFrom || !transfTo) {
      Alert.alert('Atenção', 'Selecione origem e destino');
      return;
    }
    if (transfFrom === transfTo) {
      Alert.alert('Atenção', 'Origem e destino devem ser diferentes');
      return;
    }
    const v = parseFloat(transfValor);
    if (!v || v <= 0) {
      Alert.alert('Atenção', 'Informe um valor válido');
      return;
    }
    try {
      await api.post('/api/pdv-origem-saldo/transferir', {
        origem: transfFrom,
        destino: transfTo,
        valor: v,
        descricao: transfDesc,
      });
      await carregarOrigemSaldos();
      setTransfValor('');
      setTransfDesc('');
      Alert.alert('Sucesso', 'Transferência realizada');
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao transferir');
    }
  };

  // ---- Caixa (sub-caixa diário) ----
  const carregarCaixaAtual = async () => {
    try {
      const res = await api.get('/api/pdv-caixa-controle/atual');
      setCaixaAtual(res.data || null);
    } catch (error) {
      console.log('Erro ao buscar caixa atual');
    }
  };

  const carregarCaixaHistorico = async () => {
    try {
      const res = await api.get('/api/pdv-caixa-controle/historico');
      setCaixaHistorico(res.data?.caixas || []);
    } catch (error) {
      console.log('Erro ao buscar histórico de caixa');
    }
  };

  const abrirCaixa = async () => {
    setSavingCaixa(true);
    try {
      await api.post('/api/pdv-caixa-controle/abrir', {
        saldoInicial: parseFloat(caixaSaldoInicial) || 0,
        observacao: caixaObsAbrir || null,
        origemBAG: caixaOrigemBAG !== '' ? parseFloat(caixaOrigemBAG) : null,
        origemMAQUINA: caixaOrigemMAQUINA !== '' ? parseFloat(caixaOrigemMAQUINA) : null,
      });
      setAbrirCaixaVisible(false);
      setCaixaSaldoInicial('');
      setCaixaObsAbrir('');
      setCaixaOrigemBAG('');
      setCaixaOrigemMAQUINA('');
      await carregarCaixaAtual();
      await carregarOrigemSaldos();
      Alert.alert('Sucesso', 'Caixa aberto com sucesso!');
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao abrir caixa');
    } finally {
      setSavingCaixa(false);
    }
  };

  const fecharCaixa = async () => {
    setSavingCaixa(true);
    try {
      await api.put('/api/pdv-caixa-controle/fechar', {
        observacao: caixaObsFechar || null,
      });
      setFecharCaixaVisible(false);
      setCaixaObsFechar('');
      await carregarCaixaAtual();
      await carregarOrigemSaldos();
      Alert.alert('Sucesso', 'Caixa fechado e migrado para o registro mensal! BAG, MÁQUINA e CAIXA foram zerados.');
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao fechar caixa');
    } finally {
      setSavingCaixa(false);
    }
  };

  const carregarGastosBar = async () => {
    setLoadingGastosBar(true);
    try {
      const [semanas, resumo, premios] = await Promise.all([
        api.get('/api/pdv-gastos-bar'),
        api.get('/api/pdv-gastos-bar/resumo'),
        // Falha nos prêmios não deve esconder os gastos dos funcionários
        api.get('/api/pdv-premio/semanas').catch(() => ({ data: [] })),
      ]);
      setGastosBarSemanas(semanas.data || []);
      setGastosBarResumo(resumo.data || []);
      setGastosBarPremios(premios.data || []);
    } catch (error) {
      console.log('Erro ao buscar gastos bar');
    } finally {
      setLoadingGastosBar(false);
    }
  };

  const gastosBarLimparFiltros = () => {
    setGastosBarFiltroDataInicio('');
    setGastosBarFiltroDataFim('');
    setGastosBarFiltroTipo('todos');
  };

  const gastosBarDentroDoPeriodo = (createdAt) => {
    if (!gastosBarFiltroDataInicio && !gastosBarFiltroDataFim) return true;
    const data = new Date(createdAt);
    if (gastosBarFiltroDataInicio && data < new Date(`${gastosBarFiltroDataInicio}T00:00:00`)) return false;
    if (gastosBarFiltroDataFim && data > new Date(`${gastosBarFiltroDataFim}T23:59:59`)) return false;
    return true;
  };

  // Aplica os filtros de data e tipo sobre as semanas, recalculando os totais exibidos
  const gastosBarSemanasFiltradas = useMemo(() => {
    const mostrarProduto = gastosBarFiltroTipo === 'todos' || gastosBarFiltroTipo === 'PRODUTO';
    const mostrarVale = gastosBarFiltroTipo === 'todos' || gastosBarFiltroTipo === 'VALE';
    const mostrarDesconto = gastosBarFiltroTipo === 'todos' || gastosBarFiltroTipo === 'DESCONTO';
    return gastosBarSemanas
      .map((semana) => {
        const produtos = mostrarProduto ? (semana.produtos || []).filter((g) => gastosBarDentroDoPeriodo(g.createdAt)) : [];
        const vales = mostrarVale ? (semana.vales || []).filter((g) => gastosBarDentroDoPeriodo(g.createdAt)) : [];
        const descontos = mostrarDesconto ? (semana.descontos || []).filter((g) => gastosBarDentroDoPeriodo(g.createdAt)) : [];
        const totalProdutos = produtos.reduce((s, g) => s + (g.valorTotal || 0), 0);
        const totalVales = vales.reduce((s, g) => s + (g.valorTotal || 0), 0);
        const totalDescontos = descontos.reduce((s, g) => s + (g.valorTotal || 0), 0);
        return { ...semana, produtos, vales, descontos, totalProdutos, totalVales, totalDescontos, total: totalProdutos + totalVales + totalDescontos };
      })
      .filter((semana) => semana.produtos.length + semana.vales.length + semana.descontos.length > 0);
  }, [gastosBarSemanas, gastosBarFiltroDataInicio, gastosBarFiltroDataFim, gastosBarFiltroTipo]);

  // Aplica os filtros de data e tipo sobre o resumo por funcionário, recalculando os totais exibidos
  const gastosBarResumoFiltrado = useMemo(() => {
    return gastosBarResumo
      .map((func) => {
        const itens = (func.itens || []).filter(
          (g) => (gastosBarFiltroTipo === 'todos' || g.tipo === gastosBarFiltroTipo) && gastosBarDentroDoPeriodo(g.createdAt)
        );
        const totalProdutos = itens.filter((g) => g.tipo === 'PRODUTO').reduce((s, g) => s + (g.valorTotal || 0), 0);
        const totalVales = itens.filter((g) => g.tipo === 'VALE').reduce((s, g) => s + (g.valorTotal || 0), 0);
        const totalDescontos = itens.filter((g) => g.tipo === 'DESCONTO').reduce((s, g) => s + (g.valorTotal || 0), 0);
        return { ...func, itens, totalProdutos, totalVales, totalDescontos, total: totalProdutos + totalVales + totalDescontos };
      })
      .filter((func) => func.itens.length > 0);
  }, [gastosBarResumo, gastosBarFiltroDataInicio, gastosBarFiltroDataFim, gastosBarFiltroTipo]);

  const gastosBarPremiosFiltrados = useMemo(
    () =>
      gastosBarPremios
        .map((semana) => {
          const premios = (semana.premios || []).filter((p) => gastosBarDentroDoPeriodo(p.createdAt));
          return { ...semana, premios, total: premios.reduce((s, p) => s + (p.valor || 0), 0) };
        })
        .filter((semana) => semana.premios.length > 0),
    [gastosBarPremios, gastosBarFiltroDataInicio, gastosBarFiltroDataFim]
  );

  const abrirComprovantesPremio = async (premio) => {
    setComprovantes({ premio, loading: true });
    try {
      const res = await api.get(`/api/pdv-premio/${premio.id}/comprovantes`);
      setComprovantes({ premio, loading: false, imagem1: res.data?.imagem1, imagem2: res.data?.imagem2 });
    } catch (error) {
      setComprovantes(null);
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar os comprovantes');
    }
  };

  const renderLinhaPremio = (p) => (
    <View key={p.id} style={styles.caixaTransacaoRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.caixaTransacaoDesc}>
          {(p.origens || []).length > 0
            ? p.origens.map((o) => `${o.nome} R$ ${formatarValor(o.valor)}`).join(' · ')
            : 'Prêmio de máquina'}
        </Text>
        <Text style={styles.caixaTransacaoTime}>
          {new Date(p.createdAt).toLocaleString('pt-BR', {
            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
          })}
          {p.observacao ? `  · ${p.observacao}` : ''}
        </Text>
      </View>
      <IconButton icon="image-multiple-outline" size={20} iconColor="#2196F3" onPress={() => abrirComprovantesPremio(p)} />
      <Text style={[styles.caixaTransacaoValor, { color: '#ff6b6b' }]}>R$ {formatarValor(p.valor || 0)}</Text>
    </View>
  );

  // Prêmios são independentes: nunca aparecem dentro dos totais de um funcionário.
  const renderPremiosGastosBar = () => {
    if (gastosBarPremiosFiltrados.length === 0) {
      return <Text style={styles.subModuloVazio}>Nenhum prêmio registrado.</Text>;
    }
    if (gastosBarView === 'funcionarios') {
      const todos = gastosBarPremiosFiltrados.flatMap((s) => s.premios);
      const total = gastosBarPremiosFiltrados.reduce((s, semana) => s + semana.total, 0);
      return (
        <Card style={styles.caixaCard}>
          <Card.Content>
            <View style={styles.caixaStatusRow}>
              <Text style={styles.gastosBarFuncNome}>🎰 Prêmios de máquina</Text>
              <Text style={styles.caixaHistItem}>Total: R$ {formatarValor(total)}</Text>
            </View>
            <Text style={styles.gastosBarNota}>Sem vínculo com funcionário. {todos.length} prêmio(s).</Text>
            {todos.map(renderLinhaPremio)}
          </Card.Content>
        </Card>
      );
    }
    return gastosBarPremiosFiltrados.map((semana) => (
      <Card key={semana.semana} style={styles.caixaCard}>
        <Card.Content>
          <View style={styles.caixaStatusRow}>
            <Text style={styles.gastosBarSemanaTitulo}>
              📅 Semana de {new Date(semana.semana + 'T00:00:00').toLocaleDateString('pt-BR')}
            </Text>
            <Text style={styles.caixaHistItem}>Total: R$ {formatarValor(semana.total)}</Text>
          </View>
          {semana.premios.map(renderLinhaPremio)}
        </Card.Content>
      </Card>
    ));
  };

  const carregarOrigemHistorico = async (nome) => {
    if (origemHistoricoNome === nome) {
      setOrigemHistoricoNome(null);
      setOrigemHistoricoMovs([]);
      return;
    }
    setLoadingOrigemHistorico(true);
    setOrigemHistoricoNome(nome);
    setOrigemHistoricoMovs([]);
    try {
      const res = await api.get(
        `/api/pdv-origem-saldo/${encodeURIComponent(nome)}/historico?limit=30`
      );
      setOrigemHistoricoMovs(res.data?.movimentos || []);
    } catch (error) {
      console.log('Erro ao buscar histórico da origem');
    } finally {
      setLoadingOrigemHistorico(false);
    }
  };

  const abrirCaixaTab = () => {
    setSubTab('caixa');
    setCaixaSubTab('atual');
    carregarCaixaAtual();
  };

  // ---- Pedidos ----
  const PEDIDO_STATUS = ['pending', 'preparing', 'ready', 'delivered'];
  const PEDIDO_STATUS_LABELS = {
    pending: 'Pendente',
    preparing: 'Em preparo',
    ready: 'Pronto para retirada',
    delivered: 'Entregue',
    cancelled: 'Cancelado',
  };
  const proximoStatus = (status) => {
    const idx = PEDIDO_STATUS.indexOf(status);
    if (idx === -1 || idx >= PEDIDO_STATUS.length - 1) return null;
    return PEDIDO_STATUS[idx + 1];
  };

  const carregarUltimosPedidos = async () => {
    setLoadingPedidos(true);
    try {
      const params = {};
      if (pedidosDataInicio) params.dataInicio = pedidosDataInicio;
      if (pedidosDataFim) params.dataFim = pedidosDataFim;
      const r = await api.get('/api/sales', { params });
      setUltimosPedidos(r.data || []);
    } catch (e) {
      Alert.alert('Erro', 'Erro ao carregar pedidos');
    } finally {
      setLoadingPedidos(false);
    }
  };

  const carregarPedidosOnline = async (statusArg) => {
    const status = statusArg !== undefined ? statusArg : onlineStatusFiltro;
    setLoadingOnline(true);
    try {
      const params = {};
      if (status) params.status = status;
      const r = await api.get('/api/sales/online', { params });
      setPedidosOnline(r.data || []);
    } catch (e) {
      Alert.alert('Erro', 'Erro ao carregar pedidos online');
    } finally {
      setLoadingOnline(false);
    }
  };

  const atualizarStatusOnline = async (pedidoId, novoStatus) => {
    setAtualizandoStatusId(pedidoId);
    try {
      const r = await api.put(`/api/sales/${pedidoId}/status`, { status: novoStatus });
      setPedidosOnline((prev) =>
        prev.map((p) => (p.id === pedidoId ? { ...p, statusPedido: novoStatus } : p))
      );
      const wpp = r.data?.whatsapp;
      if (wpp?.link) {
        Linking.openURL(wpp.link).catch(() => {});
      } else if (wpp && wpp.hasPhone === false) {
        Alert.alert('Status atualizado', `"${PEDIDO_STATUS_LABELS[novoStatus]}". Cliente sem telefone para WhatsApp.`);
      }
      if (onlineStatusFiltro && onlineStatusFiltro !== novoStatus) carregarPedidosOnline();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao atualizar status');
    } finally {
      setAtualizandoStatusId(null);
    }
  };

  // Uma unidade só é abastecida por conversão a partir de uma irmã não fracional com
  // estoque (a "garrafa" pai). Dose nunca vira Dose — mesma regra aplicada no backend.
  const temIrmaoConvertivelEm = (lista, alvo) => {
    if (!alvo || alvo.productId == null) return false;
    if (alvo.controlaMontante) return false; // montante já cobre todas as unidades do produto
    const alvoEq = equivMap[alvo.unit];
    return lista.some((item) => {
      if (item.productId !== alvo.productId || item.id === alvo.id) return false;
      if ((item.quantity ?? 0) < 1) return false;
      const itemEq = equivMap[item.unit];
      if (itemEq?.isFractional) return false;
      if (alvoEq?.isFractional) return (alvoEq.fractionalValue || 0) > 0;
      return (itemEq?.value || 1) > (alvoEq?.value || 1);
    });
  };

  const hasConversionSibling = (produto) =>
    produto?.isCombo ? comboAbastecivelPorConversao(produto) : temIrmaoConvertivelEm(produtos, produto);

  // Combos usam o rótulo da variação de venda no lugar da unidade de medida.
  const rotuloUnidade = (produto) =>
    produto?.isCombo ? produto.comboNome || produto.unit : produto?.unit;

  // Distingue opções do mesmo produto em unidades diferentes (ex.: Dreher 50 ML x 900 ML).
  const rotuloOpcao = (opcao) => {
    const unidade = opcao.estoque?.unit;
    return unidade ? `${opcao.nome} · ${unidade}` : opcao.nome;
  };

  // Verifica se um ingrediente de composição (unidade zerada) pode ser atendido
  // por conversão automática de outra unidade do mesmo produto com estoque.
  const temIrmaoConvertivel = (estoqueOpcao) =>
    temIrmaoConvertivelEm(estoqueCompleto, estoqueOpcao);

  // Combo zerado continua vendável se cada grupo obrigatório pode ser suprido por estoque ou conversão.
  const comboAbastecivelPorConversao = (combo) => {
    const grupos = (combo?.composicoes || []).filter((c) => c.obrigatorio);
    if (grupos.length === 0) return false;
    const viavel = (o) => (o.estoque?.quantity ?? 0) >= 1 || temIrmaoConvertivel(o.estoque);
    return grupos.every((grupo) => {
      const opcoes = (grupo.opcoes || []).filter((o) => o.disponivel && o.estoque);
      const bases = opcoes.filter((o) => o.base);
      if (!bases.every(viavel)) return false;
      const quotaBase = bases.reduce((s, o) => s + Math.max(1, o.consomeQtd || 1), 0);
      const restante = Math.max(0, Math.max(1, grupo.maxOpcoes || 1) - quotaBase);
      return restante === 0 || opcoes.some((o) => !o.base && viavel(o));
    });
  };

  // Item composto (combo/dose) não tem estoque próprio: a baixa ocorre nos componentes.
  // Pode passar do disponível se cada componente que não cobre a quantidade tem unidade-pai para converter.
  const compostoPodeConverter = (produtoRef, composicaoJSON, quantidade) => {
    let selecoes;
    try { selecoes = JSON.parse(composicaoJSON || '{}'); } catch { return false; }
    let temSelecao = false;
    for (const comp of produtoRef?.composicoes || []) {
      for (const sel of selecoes[comp.id] || []) {
        const opcao = (comp.opcoes || []).find((o) => o.id === sel.id);
        if (!opcao?.estoque) continue;
        temSelecao = true;
        const necessario = quantidade * (sel.qtd || 1);
        if ((opcao.estoque.quantity ?? 0) >= necessario) continue;
        if (!temIrmaoConvertivel(opcao.estoque)) return false;
      }
    }
    return temSelecao;
  };

  // Componentes marcados como base já entram selecionados e não podem ser removidos.
  const selecoesIniciais = (produto) => {
    const iniciais = {};
    (produto.composicoes || []).forEach((comp) => {
      const bases = (comp.opcoes || []).filter((o) => o.base && o.disponivel);
      if (bases.length > 0) iniciais[comp.id] = bases.map((o) => ({ id: o.id, qtd: 1 }));
    });
    return iniciais;
  };

  // O mesmo fluxo (estoque, composição) serve ao carrinho do PDV e ao carrinho da comanda.
  const listaDoDestino = (destino) =>
    destino === 'comanda' ? [comandaAddCarrinho, setComandaAddCarrinho] : [carrinho, setCarrinho];

  const adicionarAoCarrinho = (produto, destino = 'carrinho') => {
    // Produto com composição (dose / componentes): abre modal de seleção
    if (produto.composicoes && produto.composicoes.length > 0) {
      setCompSelections(selecoesIniciais(produto));
      setCompDestino(destino);
      setCompModalProduct(produto);
      return;
    }
    const [carrinho, setCarrinho] = listaDoDestino(destino);
    const key = `simple-${produto.id}`;
    const itemExistente = carrinho.find((item) => item.compostoKey === key);
    const maxAvailable = itemExistente?.maxQuantity ?? produto.quantity ?? 0;
    const novaQuantidade = itemExistente ? itemExistente.quantidade + 1 : 1;

    if (maxAvailable < novaQuantidade && !hasConversionSibling(produto)) {
      Alert.alert('Estoque', `Estoque insuficiente para "${produto.name}". Disponível: ${maxAvailable}.`);
      return;
    }

    if (itemExistente) {
      setCarrinho(
        carrinho.map((item) =>
          item.compostoKey === key
            ? { ...item, quantidade: novaQuantidade }
            : item
        )
      );
    } else {
      setCarrinho([
        ...carrinho,
        {
          id: produto.id,
          name: produto.name,
          value: produto.value,
          unit: produto.unit,
          maxQuantity: produto.quantity,
          quantidade: 1,
          compostoKey: key,
        },
      ]);
    }
  };

  // Incrementa a quantidade de um item já no carrinho (respeita compostoKey)
  const incrementarCarrinho = (item, destino = 'carrinho') => {
    const [carrinho, setCarrinho] = listaDoDestino(destino);
    const productRef = produtos.find((p) => p.id === item.id) || item;
    const maxAvailable = productRef?.quantity ?? item.maxQuantity ?? 0;
    const novaQuantidade = (item.quantidade || 1) + 1;

    const podeConverter = item.composicao
      ? compostoPodeConverter(productRef, item.composicao, novaQuantidade)
      : hasConversionSibling(productRef);
    if (maxAvailable < novaQuantidade && !podeConverter) {
      Alert.alert('Estoque', `Estoque insuficiente para "${item.name}". Disponível: ${maxAvailable}.`);
      return;
    }

    setCarrinho(
      carrinho.map((i) =>
        i.compostoKey === item.compostoKey ? { ...i, quantidade: novaQuantidade } : i
      )
    );
  };

  const removerDoCarrinho = (item, destino = 'carrinho') => {
    const [carrinho, setCarrinho] = listaDoDestino(destino);
    const alvo = carrinho.find((i) => i.compostoKey === item.compostoKey);
    if (!alvo) return;
    if (alvo.quantidade > 1) {
      setCarrinho(
        carrinho.map((i) =>
          i.compostoKey === item.compostoKey ? { ...i, quantidade: i.quantidade - 1 } : i
        )
      );
    } else {
      setCarrinho(carrinho.filter((i) => i.compostoKey !== item.compostoKey));
    }
  };

  // Seleções de composição: { [composicaoId]: [{ id, qtd }] }
  const selecoesDoGrupo = (composicaoId) => compSelections[composicaoId] || [];

  const qtdSelecionada = (composicaoId, opcaoId) =>
    selecoesDoGrupo(composicaoId).find((s) => s.id === opcaoId)?.qtd || 0;

  // Quota do grupo já consumida (uma opção exclusiva consome a quota inteira).
  const quotaUsada = (comp) =>
    selecoesDoGrupo(comp.id).reduce((soma, s) => {
      const opcao = (comp.opcoes || []).find((o) => o.id === s.id);
      return soma + s.qtd * Math.max(1, opcao?.consomeQtd || 1);
    }, 0);

  // Uma opção fica bloqueada quando conflita com o que já foi escolhido:
  // exclusiva com algo selecionado, ou comum com uma exclusiva ativa.
  const opcaoBloqueada = (comp, opcao) => {
    const sel = selecoesDoGrupo(comp.id);
    if (sel.length === 0) return false;
    const temExclusivaAtiva = sel.some(
      (s) => (comp.opcoes || []).find((o) => o.id === s.id)?.exclusivo
    );
    if (temExclusivaAtiva) return !sel.some((s) => s.id === opcao.id);
    return !!opcao.exclusivo;
  };

  // Itens base ocupam quota mas não exigem ação do operador.
  const grupoSoTemBase = (comp) =>
    (comp.opcoes || []).filter((o) => o.disponivel).every((o) => o.base);

  const alterarQtdOpcao = (comp, opcao, delta) => {
    if (opcao.base && delta < 0) return; // item base do combo não pode ser removido
    setCompSelections((prev) => {
      const atual = prev[comp.id] || [];
      const existente = atual.find((s) => s.id === opcao.id);
      const novaQtd = (existente?.qtd || 0) + delta;

      if (novaQtd <= 0) {
        return { ...prev, [comp.id]: atual.filter((s) => s.id !== opcao.id) };
      }
      // Opção exclusiva (ex.: Vibe 2L) substitui toda a seleção do grupo.
      if (opcao.exclusivo) return { ...prev, [comp.id]: [{ id: opcao.id, qtd: 1 }] };

      const consumo = Math.max(1, opcao.consomeQtd || 1);
      const usadaSemEsta = atual
        .filter((s) => s.id !== opcao.id)
        .reduce((soma, s) => {
          const o = (comp.opcoes || []).find((x) => x.id === s.id);
          return soma + s.qtd * Math.max(1, o?.consomeQtd || 1);
        }, 0);
      const max = comp.maxOpcoes || 1;
      if (usadaSemEsta + novaQtd * consumo > max) return prev;

      return {
        ...prev,
        [comp.id]: existente
          ? atual.map((s) => (s.id === opcao.id ? { ...s, qtd: novaQtd } : s))
          : [...atual, { id: opcao.id, qtd: novaQtd }],
      };
    });
  };

  // Alterna uma opção dentro de uma composição (grupos sem quantidade)
  const toggleCompOpcao = (comp, opcao) => {
    if (opcao.base) return; // item base do combo é fixo
    const { id: composicaoId, multiplo, maxOpcoes } = comp;
    setCompSelections((prev) => {
      const atual = prev[composicaoId] || [];
      if (atual.some((s) => s.id === opcao.id)) {
        return { ...prev, [composicaoId]: atual.filter((s) => s.id !== opcao.id) };
      }
      const nova = { id: opcao.id, qtd: 1 };
      if (!multiplo || opcao.exclusivo) return { ...prev, [composicaoId]: [nova] };
      if (quotaUsada(comp) + Math.max(1, opcao.consomeQtd || 1) > (maxOpcoes || 1)) {
        return { ...prev, [composicaoId]: [...atual.slice(1), nova] };
      }
      return { ...prev, [composicaoId]: [...atual, nova] };
    });
  };

  // Um grupo está completo quando atende o mínimo/quota exigida
  const grupoCompleto = (comp) => {
    const usada = quotaUsada(comp);
    if (grupoSoTemBase(comp)) return true;
    if (usada === 0) return false;
    // Opção exclusiva fecha o grupo sozinha, independente da quota exigida.
    const sel = selecoesDoGrupo(comp.id);
    if (sel.some((s) => (comp.opcoes || []).find((o) => o.id === s.id)?.exclusivo)) return true;
    if (comp.exigeTotalExato) return usada >= (comp.maxOpcoes || 1);
    const montagem = comp.multiplo && (comp.valorAdicional || 0) > 0;
    if (montagem) return usada >= (comp.minOpcoes || 1);
    return comp.multiplo ? usada >= (comp.maxOpcoes || 1) : usada >= 1;
  };

  // Valor extra do grupo conforme a regra (montagem por porção ou valor por componente)
  const extraDoGrupo = (comp) => {
    const sel = selecoesDoGrupo(comp.id);
    const totalPorcoes = sel.reduce((s, x) => s + x.qtd, 0);
    if (comp.multiplo && (comp.valorAdicional || 0) > 0) {
      const pagas = Math.max(0, totalPorcoes - (comp.porcoesGratis || 0));
      return pagas * (comp.valorAdicional || 0);
    }
    return sel.reduce((soma, s) => {
      const opcao = (comp.opcoes || []).find((o) => o.id === s.id);
      return soma + (opcao?.valorExtra || 0) * s.qtd;
    }, 0);
  };

  // Confirma a composição e adiciona o item montado ao carrinho
  const confirmComposicao = () => {
    if (!compModalProduct) return;
    if (
      compModalProduct.quantity < 1 &&
      !hasConversionSibling(compModalProduct) &&
      !compostoPodeConverter(compModalProduct, JSON.stringify(compSelections), 1)
    ) {
      Alert.alert('Estoque', `Estoque insuficiente para "${compModalProduct.name}".`);
      return;
    }
    const comps = compModalProduct.composicoes || [];
    for (const comp of comps) {
      if (comp.obrigatorio && !grupoCompleto(comp)) {
        Alert.alert(
          'Atenção',
          comp.exigeTotalExato
            ? `Selecione ${comp.maxOpcoes} itens em "${comp.nome}".`
            : `Selecione uma opção para "${comp.nome}".`
        );
        return;
      }
    }
    let extraTotal = 0;
    const labelParts = [];
    comps.forEach((comp) => {
      extraTotal += extraDoGrupo(comp);
      const sel = selecoesDoGrupo(comp.id);
      if (sel.length > 0) {
        const nomes = sel.map((s) => {
          const opcao = (comp.opcoes || []).find((o) => o.id === s.id);
          return s.qtd > 1 ? `${s.qtd}x ${opcao?.nome}` : opcao?.nome;
        });
        labelParts.push(`${comp.nome}: ${nomes.join(', ')}`);
      }
    });
    const finalPrice = compModalProduct.value + extraTotal;
    const composicaoLabel = labelParts.join(' | ');
    const composicaoJSON = JSON.stringify(compSelections);
    const key = `${compModalProduct.id}__${composicaoJSON}`;
    const [carrinho, setCarrinho] = listaDoDestino(compDestino);
    const existente = carrinho.find((i) => i.compostoKey === key);
    if (existente) {
      setCarrinho(
        carrinho.map((i) =>
          i.compostoKey === key ? { ...i, quantidade: i.quantidade + 1 } : i
        )
      );
    } else {
      setCarrinho([
        ...carrinho,
        {
          id: compModalProduct.id,
          name: compModalProduct.name,
          value: finalPrice,
          unit: compModalProduct.unit,
          maxQuantity: compModalProduct.quantity,
          quantidade: 1,
          compostoKey: key,
          composicao: composicaoJSON,
          composicaoLabel,
        },
      ]);
    }
    setCompModalProduct(null);
    setCompSelections({});
  };

  // Cadastro rápido de cliente durante o fluxo de fiado/comanda
  const cadastrarClienteInline = async () => {
    const nome = novoClienteNome.trim();
    if (!nome) {
      Alert.alert('Atenção', 'Informe o nome do cliente');
      return;
    }
    setSavingCliente(true);
    try {
      const res = await api.post('/api/clients', { name: nome, totalDebt: 0 });
      const novo = res.data;
      await carregarClientes();
      if (novo?.id) setClienteFiadoId(novo.id);
      setNovoClienteNome('');
      Alert.alert('Sucesso', 'Cliente cadastrado!');
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao cadastrar cliente');
    } finally {
      setSavingCliente(false);
    }
  };

  const calcularSubtotal = () =>
    carrinho.reduce((total, item) => total + item.value * item.quantidade, 0);

  // Taxa do saque na venda, antes de qualquer desconto
  const saqueFeeBruta = () => {
    const s = parseFloat(saqueVendaValor) || 0;
    return s > 0 ? s * (taxaSaque / 100) : 0;
  };

  // O desconto incide sobre produtos + taxa do saque (rateado proporcionalmente)
  const calcularDesconto = (subtotal) => {
    const v = parseFloat(String(descontoValor).replace(',', '.')) || 0;
    if (v <= 0) return 0;
    const base = subtotal + saqueFeeBruta();
    if (descontoTipo === 'PERCENTUAL') {
      return Math.min((base * v) / 100, base);
    }
    return Math.min(v, base);
  };

  const calcularDescontoSaqueVenda = (subtotal) => {
    const fee = saqueFeeBruta();
    if (fee <= 0) return 0;
    return Number(((calcularDesconto(subtotal) * fee) / (subtotal + fee)).toFixed(2));
  };

  // Total dos produtos já com a parte do desconto que cabe a eles
  const calcularTotalFinal = () => {
    const subtotal = calcularSubtotal();
    return subtotal - (calcularDesconto(subtotal) - calcularDescontoSaqueVenda(subtotal));
  };

  // Identifica o comportamento da forma de pagamento
  const tipoForma = (forma) => {
    if (!forma) return 'outros';
    if (forma.pointType === 'pix_online') return 'pix';
    // Maquininha (Mercado Pago Point): crédito, débito ou "cliente escolhe"
    if (forma.pointEnabled) return 'point';
    if (forma.valor === 'dinheiro') return 'dinheiro';
    if (forma.valor === 'vale') return 'vale';
    if (forma.valor === 'pendente') return 'fiado';
    return 'outros';
  };

  // Pagamento dividido: formas escolhidas com valor informado
  const numero = (t) => parseFloat(String(t).replace(',', '.')) || 0;
  const formaPorId = (id) => formasPagamento.find((f) => String(f.id) === String(id));
  const pagamentosValidos = () =>
    dividirPagamento
      ? pagamentosDivididos
          .map((p) => ({ forma: formaPorId(p.formaId), valor: numero(p.valor) }))
          .filter((p) => p.forma && p.valor > 0)
      : [];
  const somaDividida = () => pagamentosDivididos.reduce((s, p) => s + numero(p.valor), 0);
  const pagamentoUsa = (tipo) =>
    dividirPagamento
      ? pagamentosValidos().some((p) => tipoForma(p.forma) === tipo)
      : tipoForma(formaSelecionada) === tipo;

  // Ao escolher Fiado, a lista de clientes é carregada automaticamente (igual ao web)
  const usaFiado = pagamentoUsa('fiado');
  useEffect(() => {
    if (checkoutVisible && usaFiado) carregarClientes();
  }, [checkoutVisible, usaFiado]);

  // Cliente com comanda aberta: a venda pendente entra nela (a API faz a inclusão e valida o limite)
  useEffect(() => {
    if (!checkoutVisible || !clienteFiadoId) {
      setComandaAbertaCliente(null);
      return;
    }
    let ativo = true;
    api
      .get('/api/pdv-comandas-pendentes')
      .then((res) => {
        const cliente = (res.data || []).find((c) => c.id === clienteFiadoId);
        if (ativo) {
          setComandaAbertaCliente(
            cliente ? { numero: cliente.comandas?.[0]?.id, total: cliente.totalComandas || 0 } : null
          );
        }
      })
      .catch(() => ativo && setComandaAbertaCliente(null));
    return () => {
      ativo = false;
    };
  }, [clienteFiadoId, checkoutVisible]);

  // Fiado (contas antigas) e comandas abertas são dados distintos do cliente.
  const verFiadoCliente = async () => {
    setCarregandoDetalhe('fiado');
    try {
      const res = await api.get(`/api/clients/${clienteFiadoId}`);
      setFiadoDetalhe(res.data);
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar o fiado do cliente');
    } finally {
      setCarregandoDetalhe(null);
    }
  };

  const verComandasCliente = async () => {
    setCarregandoDetalhe('comandas');
    try {
      const res = await api.get('/api/pdv-comandas-pendentes');
      const cliente = (res.data || []).find((c) => c.id === clienteFiadoId);
      setComandasDetalhe(
        cliente || {
          id: clienteFiadoId,
          name: clientes.find((c) => c.id === clienteFiadoId)?.name || 'Cliente',
          comandas: [],
          totalComandas: 0,
        }
      );
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível carregar as comandas do cliente');
    } finally {
      setCarregandoDetalhe(null);
    }
  };

  const formatarDataCurta = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');

  const abrirCheckout = () => {
    if (carrinho.length === 0) {
      Alert.alert('Atenção', 'Adicione produtos ao carrinho');
      return;
    }
    setComandaEmPagamento(null);
    setFormaSelecionada(null);
    setDividirPagamento(false);
    setPagamentosDivididos([{ formaId: '', valor: '' }, { formaId: '', valor: '' }]);
    setValorRecebido('');
    setSenhaVale('');
    setClienteFiadoId(null);
    setClienteBusca('');
    setDescontoTipo('VALOR');
    setDescontoValor('');
    setSaqueVendaValor('');
    setCheckoutVisible(true);
  };

  const montarBodyVenda = ({ paymentLabel, amountReceived, change, valePassword, pendenteClientId, splitPayments }) => {
    const subtotal = calcularSubtotal();
    const descontoAmount = calcularDesconto(subtotal);
    const descontoSaqueV = calcularDescontoSaqueVenda(subtotal);
    const finalTotal = subtotal - (descontoAmount - descontoSaqueV);
    const cliente = clientes.find((c) => c.id === pendenteClientId);
    const saqueV = parseFloat(saqueVendaValor) || 0;

    return {
      items: carrinho.map((i) => ({
        id: i.id,
        name: i.name,
        price: i.value,
        quantity: i.quantidade,
        unit: i.unit,
        maxQuantity: i.maxQuantity,
        ...(i.composicao
          ? { composicao: i.composicao, composicaoLabel: i.composicaoLabel }
          : {}),
      })),
      total: finalTotal,
      paymentMethod: paymentLabel,
      customerName: cliente?.name || 'Cliente não identificado',
      amountReceived: amountReceived != null ? amountReceived : finalTotal,
      change: change != null ? change : 0,
      date: new Date().toISOString(),
      discount:
        descontoAmount > 0
          ? { tipo: descontoTipo, valor: descontoAmount, cupomCodigo: null }
          : null,
      splitPayments: splitPayments || null,
      pendente: pendenteClientId ? { clientId: pendenteClientId } : null,
      vale: valePassword ? { password: valePassword } : null,
      saque: saqueV > 0 ? { valor: saqueV, taxa: taxaSaque, desconto: descontoSaqueV } : null,
      subtotal,
      finalTotal,
    };
  };

  // Registra no Gastos Bar cada item pago com Vale
  const registrarGastosBarPorVale = async () => {
    const funcionario = user?.name || 'Operador';
    for (const item of carrinho) {
      const valorTotalItem = Number((item.value * item.quantidade).toFixed(2));
      try {
        await api.post('/api/pdv-gastos-bar', {
          tipo: 'PRODUTO',
          funcionario,
          descricao: item.name,
          quantidade: item.quantidade,
          valorUnitario: Number(item.value.toFixed(2)),
          valorTotal: valorTotalItem,
        });
      } catch (error) {
        console.error('Erro ao registrar gasto bar:', error);
      }
    }
  };

  const enviarVenda = async (body) => {
    const res = await api.post('/api/sales', body);
    return res.data;
  };

  // Fecha uma comanda (pagamento de comanda pendente)
  const fecharComanda = async (label) => {
    const res = await api.put(`/api/pdv-comandas/${comandaEmPagamento.id}/fechar`, {
      paymentMethod: label,
    });
    return res.data;
  };

  // Carrega os itens de uma comanda no carrinho e abre o checkout
  const iniciarPagamentoComanda = (comanda, clienteNome) => {
    const itens = (comanda.items || []).map((item, idx) => ({
      id: item.estoqueId || item.id,
      name: item.productName || item.name,
      value: item.unitPrice ?? item.price ?? 0,
      unit: item.unit || 'un',
      maxQuantity: item.quantity,
      quantidade: item.quantity,
      fromComanda: true,
      compostoKey: `comanda-${item.estoqueId || item.id}-${idx}`,
    }));
    setCarrinho(itens);
    setComandaEmPagamento({ ...comanda, clienteNome: clienteNome || comanda.clienteNome });
    setFormaSelecionada(null);
    setDividirPagamento(false);
    setPagamentosDivididos([{ formaId: '', valor: '' }, { formaId: '', valor: '' }]);
    setValorRecebido('');
    setSenhaVale('');
    setClienteFiadoId(null);
    setClienteBusca('');
    setDescontoTipo('VALOR');
    setDescontoValor('');
    setSaqueVendaValor('');
    setCheckoutVisible(true);
  };

  // ---- Incluir itens direto em uma comanda aberta ----
  const abrirAddItemComanda = (comanda, clienteNome) => {
    setComandaAdd({ ...comanda, clienteNome });
    setComandaAddCarrinho([]);
    setComandaAddBusca('');
  };

  const fecharAddItemComanda = () => {
    setComandaAdd(null);
    setComandaAddCarrinho([]);
    setComandaAddBusca('');
    setCompModalProduct(null);
    setCompDestino('carrinho');
  };

  const confirmarAddItensComanda = async () => {
    if (comandaAddCarrinho.length === 0) {
      Alert.alert('Atenção', 'Adicione pelo menos um item');
      return;
    }
    setSavingComandaAdd(true);
    try {
      const res = await api.post(`/api/pdv-comandas/${comandaAdd.id}/items`, {
        items: comandaAddCarrinho.map((i) => ({
          id: i.id,
          // A API só guarda o nome: a escolha de componentes vai junto para aparecer na comanda.
          name: i.composicaoLabel ? `${i.name} (${i.composicaoLabel})` : i.name,
          price: i.value,
          quantity: i.quantidade,
          unit: i.unit,
          ...(i.composicao ? { composicao: i.composicao, composicaoLabel: i.composicaoLabel } : {}),
        })),
      });
      const salvoOffline = !!res?.data?.offline;
      Alert.alert(
        salvoOffline ? 'Salvo offline' : 'Sucesso',
        salvoOffline
          ? 'Sem conexão: os itens foram guardados neste aparelho e serão enviados quando houver internet.'
          : 'Itens adicionados à comanda!'
      );
      fecharAddItemComanda();
      carregarComandas();
      carregarProdutos();
    } catch (error) {
      Alert.alert('Erro', error.response?.data?.error || 'Erro ao adicionar itens à comanda');
    } finally {
      setSavingComandaAdd(false);
    }
  };

  const finalizarComForma = async () => {
    const dividido = dividirPagamento;
    if (!dividido && !formaSelecionada) {
      Alert.alert('Atenção', 'Selecione uma forma de pagamento');
      return;
    }

    const finalTotal = calcularTotalFinal();
    const saqueV = parseFloat(saqueVendaValor) || 0;
    const saqueFee = Math.max(0, saqueFeeBruta() - calcularDescontoSaqueVenda(calcularSubtotal()));
    const totalCobrar = finalTotal + saqueV + saqueFee;

    // Pagamento dividido: soma das formas = total dos produtos (não combina com saque)
    let pagamentos = [];
    if (dividido) {
      if (saqueV > 0) {
        Alert.alert('Atenção', 'Saque não está disponível com pagamento dividido. Remova o saque ou a divisão.');
        return;
      }
      pagamentos = pagamentosValidos();
      const incompleto = pagamentosDivididos.some((p) => numero(p.valor) > 0 && !formaPorId(p.formaId));
      if (pagamentos.length === 0 || incompleto) {
        Alert.alert('Atenção', 'Preencha ao menos uma forma de pagamento!');
        return;
      }
      if (Math.abs(somaDividida() - finalTotal) > 0.01) {
        Alert.alert('Atenção', 'A soma dos pagamentos deve ser igual ao total!');
        return;
      }
    }

    const tipo = dividido ? 'dividido' : tipoForma(formaSelecionada);
    const label = dividido
      ? pagamentos.map((p) => `${p.forma.nome} (R$ ${formatarValor(p.valor)})`).join(' + ')
      : formaSelecionada.nome;
    const valorEmDinheiro = dividido
      ? pagamentos.filter((p) => tipoForma(p.forma) === 'dinheiro').reduce((s, p) => s + p.valor, 0)
      : totalCobrar;

    // Validações específicas
    if (pagamentoUsa('dinheiro')) {
      const recebido = parseFloat(valorRecebido) || 0;
      if (recebido < valorEmDinheiro) {
        Alert.alert('Atenção', 'Valor recebido é menor que o total');
        return;
      }
    }
    if (pagamentoUsa('vale') && !senhaVale) {
      Alert.alert('Atenção', 'Informe a senha do vale');
      return;
    }
    if (usaFiado && !clienteFiadoId) {
      Alert.alert('Atenção', 'Selecione um cliente para o fiado');
      return;
    }

    // Pix e Maquininha têm fluxo próprio (integração + polling),
    // válido também para pagamento de comanda.
    if (tipo === 'pix') {
      await iniciarPix(totalCobrar, label);
      return;
    }
    if (tipo === 'point') {
      await iniciarPagamentoPoint(formaSelecionada, totalCobrar, label);
      return;
    }

    // Fluxo direto (dinheiro / vale / fiado / outros)
    setLoading(true);
    try {
      let salvoOffline = false;
      if (comandaEmPagamento) {
        const resp = await fecharComanda(label);
        salvoOffline = !!resp?.offline;
      } else {
        const recebido = parseFloat(valorRecebido) || totalCobrar;
        const body = montarBodyVenda({
          paymentLabel: label,
          amountReceived: tipo === 'dinheiro' ? recebido : totalCobrar,
          change: tipo === 'dinheiro' ? recebido - totalCobrar : 0,
          valePassword: pagamentoUsa('vale') ? senhaVale : null,
          pendenteClientId: usaFiado ? clienteFiadoId : null,
          // O servidor identifica vale/fiado/dinheiro pelo valor interno da forma
          splitPayments: dividido
            ? pagamentos.map((p) => {
                const t = tipoForma(p.forma);
                return { forma: t === 'fiado' ? 'pendente' : t === 'vale' ? 'vale' : t === 'dinheiro' ? 'dinheiro' : p.forma.valor, valor: p.valor };
              })
            : null,
        });
        const resp = await enviarVenda(body);
        salvoOffline = !!resp?.offline;
        // Lançamentos do Gastos Bar (vale/desconto) são criados no backend em /api/sales.
      }

      Alert.alert(
        salvoOffline ? 'Salvo offline' : 'Sucesso',
        salvoOffline
          ? 'Sem conexão: o registro foi guardado neste aparelho e será enviado automaticamente quando houver internet.'
          : comandaEmPagamento ? 'Comanda paga!' : 'Venda finalizada!'
      );
      finalizarLimpeza();
    } catch (error) {
      const msg = error.response?.data?.error || 'Erro ao finalizar pagamento';
      Alert.alert('Erro', msg);
    } finally {
      setLoading(false);
    }
  };

  // Concretiza o pagamento após aprovação da máquina/Pix:
  // fecha a comanda OU cria a venda e vincula à order.
  const finalizarPagamentoAprovado = async (label, orderId) => {
    setLoading(true);
    try {
      const saque = saquePendenteRef.current;
      if (saque) {
        saquePendenteRef.current = null;
        setPointVisible(false);
        setPixVisible(false);
        try {
          await registrarSaque(saque);
          Alert.alert('Sucesso', 'Pagamento aprovado e saque registrado!');
        } catch (error) {
          Alert.alert(
            'Atenção',
            `Pagamento aprovado, mas o saque não foi registrado: ${error.response?.data?.error || 'erro de conexão'}. Registre-o manualmente.`
          );
        }
        return;
      }
      if (comandaEmPagamento) {
        await fecharComanda(label);
      } else {
        const body = montarBodyVenda({ paymentLabel: label });
        const sale = await enviarVenda(body);
        if (orderId && sale?.id) {
          try {
            await api.patch(`/api/point/orders/${orderId}`, { saleId: sale.id });
          } catch (e) {
            console.log('Falha ao vincular venda à order (ignorado)');
          }
        }
      }
      Alert.alert('Sucesso', comandaEmPagamento ? 'Comanda paga!' : 'Venda finalizada!');
      setPointVisible(false);
      setPixVisible(false);
      finalizarLimpeza();
    } catch (error) {
      const msg = error.response?.data?.error || 'Erro ao finalizar pagamento';
      Alert.alert('Erro', msg);
    } finally {
      setLoading(false);
    }
  };

  const finalizarLimpeza = () => {
    const eraComanda = !!comandaEmPagamento;
    setCarrinho([]);
    setCheckoutVisible(false);
    setDividirPagamento(false);
    setPagamentosDivididos([{ formaId: '', valor: '' }, { formaId: '', valor: '' }]);
    setValorRecebido('');
    setSenhaVale('');
    setClienteFiadoId(null);
    setDescontoValor('');
    setSaqueVendaValor('');
    setComandaEmPagamento(null);
    if (eraComanda) {
      setSubTab('comandas');
      carregarComandas();
    }
    carregarProdutos();
  };

  // ---- Maquininha (Mercado Pago Point) ----
  const iniciarPagamentoPoint = async (forma, amount, label) => {
    setLoading(true);
    try {
      const res = await api.post('/api/point/orders', {
        amount,
        paymentType: forma.pointType || null, // "credit_card" | "debit_card" | null
        description: saquePendenteRef.current
          ? `Saque PDV - R$ ${saquePendenteRef.current.valor.toFixed(2)}`
          : `Venda PDV - ${carrinho.length} item(ns)`,
        operator: user?.name || 'Operador',
      });
      pointOrderIdRef.current = res.data.id;
      setPointOrder(res.data);
      setPointStatus(res.data.status || 'waiting');
      setCheckoutVisible(false);
      setPointVisible(true);
      iniciarPollingPoint(res.data.id, label);
    } catch (error) {
      saquePendenteRef.current = null;
      const msg =
        error.response?.data?.error || 'Não foi possível iniciar o pagamento na máquina';
      Alert.alert('Erro', msg);
    } finally {
      setLoading(false);
    }
  };

  const iniciarPollingPoint = (orderId, label) => {
    if (pointPollRef.current) clearInterval(pointPollRef.current);
    pointPollRef.current = setInterval(async () => {
      try {
        const res = await api.get(`/api/point/orders/${orderId}`);
        const status = res.data.status;
        setPointStatus(status);
        if (status === 'processed' || status === 'finished') {
          clearInterval(pointPollRef.current);
          await finalizarPagamentoAprovado(label, orderId);
        } else if (['canceled', 'failed', 'expired', 'rejected'].includes(status)) {
          clearInterval(pointPollRef.current);
          saquePendenteRef.current = null;
          Alert.alert('Máquina', 'Pagamento não concluído: ' + status);
          setPointVisible(false);
        }
      } catch (error) {
        console.error('Erro ao consultar pagamento da máquina:', error);
      }
    }, 3000);
  };

  const cancelarPoint = async () => {
    if (pointPollRef.current) clearInterval(pointPollRef.current);
    saquePendenteRef.current = null;
    const orderId = pointOrderIdRef.current;
    if (orderId) {
      try {
        await api.post(`/api/point/orders/${orderId}/cancel`, {});
      } catch (e) {
        Alert.alert('Atenção', 'Não foi possível confirmar o cancelamento na máquina. Verifique o terminal antes de tentar novamente.');
      }
    }
    setPointVisible(false);
    setPointOrder(null);
  };

  // ---- Saque (troco via máquina) ----
  const saqueTaxaValor = (parseFloat(saqueValor) || 0) * (taxaSaque / 100);
  // Desconto negociado: abate só a taxa, nunca o valor entregue ao cliente
  const saqueDescontoNum = (() => {
    const v = numero(saqueDescontoValor);
    if (!(v > 0)) return 0;
    const d = saqueDescontoTipo === 'PERCENTUAL' ? (saqueTaxaValor * v) / 100 : v;
    return Number(Math.min(d, saqueTaxaValor).toFixed(2));
  })();
  const saqueCobrarMaquina = (parseFloat(saqueValor) || 0) + saqueTaxaValor - saqueDescontoNum;
  // O saque é entregue em dinheiro, então "Dinheiro" não é uma forma de pagamento válida aqui.
  const formasSaque = formasPagamento.filter((f) => f.valor !== 'dinheiro');

  const registrarSaque = async ({ valor, obs, forma, desconto }) => {
    await api.post('/api/pdv-saque', {
      valor,
      observacao: obs || null,
      formaPagamento: forma?.valor,
      formaPagamentoNome: forma?.nome,
      desconto: desconto || 0,
    });
    setSaqueValor('');
    setSaqueObs('');
    setSaqueDescontoValor('');
  };

  const caixaEstaAberto = async () => {
    const res = await api.get('/api/pdv-caixa-controle/atual');
    return res.data?.status === 'ABERTO';
  };

  const confirmarSaque = async () => {
    const valor = parseFloat(saqueValor);
    if (!valor || valor <= 0) {
      Alert.alert('Atenção', 'Informe um valor de saque válido');
      return;
    }
    const forma = formasSaque.find((f) => f.id === saqueFormaId);
    if (!forma) {
      Alert.alert('Atenção', 'Selecione a forma de pagamento');
      return;
    }
    const tipo = tipoForma(forma);
    setSavingSaque(true);
    try {
      if (tipo === 'pix' || tipo === 'point') {
        // Evita cobrar o cliente e depois não conseguir registrar a saída no caixa
        if (!(await caixaEstaAberto())) {
          Alert.alert('Atenção', 'Nenhum caixa aberto. Abra o caixa antes de realizar um saque.');
          return;
        }
        saquePendenteRef.current = { valor, obs: saqueObs, forma, desconto: saqueDescontoNum };
        const cobrar = Number(saqueCobrarMaquina.toFixed(2));
        if (tipo === 'pix') await iniciarPix(cobrar, forma.nome);
        else await iniciarPagamentoPoint(forma, cobrar, forma.nome);
        return;
      }
      await registrarSaque({ valor, obs: saqueObs, forma, desconto: saqueDescontoNum });
      Alert.alert('Sucesso', 'Saque registrado!');
    } catch (error) {
      const msg = error.response?.data?.error || 'Erro ao registrar saque';
      Alert.alert('Erro', msg);
    } finally {
      setSavingSaque(false);
    }
  };

  // ---- Pix online ----
  const iniciarPix = async (amount, label) => {
    setLoading(true);
    try {
      const res = await api.post('/api/point/pix', {
        amount,
        description: saquePendenteRef.current
          ? `Saque PDV - R$ ${saquePendenteRef.current.valor.toFixed(2)}`
          : `Venda PDV - ${carrinho.length} item(ns)`,
        operator: user?.name || 'Operador',
      });
      pixOrderIdRef.current = res.data.id;
      pixLabelRef.current = label;
      pixFinalizandoRef.current = false;
      setPixData(res.data);
      setPixStatus(res.data.status || 'waiting');
      setCheckoutVisible(false);
      setPixVisible(true);
      iniciarPollingPix(res.data.id, amount, label);
      iniciarTimerVerificacaoPix();
    } catch (error) {
      saquePendenteRef.current = null;
      const msg = error.response?.data?.error || 'Não foi possível gerar o Pix';
      Alert.alert('Erro', msg);
    } finally {
      setLoading(false);
    }
  };

  const PIX_VERIFICACAO_MANUAL_MS = 45000;

  const pararMonitoramentoPix = () => {
    if (pixPollRef.current) clearInterval(pixPollRef.current);
    if (pixVerificarTimerRef.current) clearTimeout(pixVerificarTimerRef.current);
    pixPollRef.current = null;
    pixVerificarTimerRef.current = null;
    setPixPodeVerificar(false);
  };

  // Após 45s sem confirmação, libera o botão de consulta manual ao Mercado Pago
  const iniciarTimerVerificacaoPix = () => {
    if (pixVerificarTimerRef.current) clearTimeout(pixVerificarTimerRef.current);
    setPixPodeVerificar(false);
    pixVerificarTimerRef.current = setTimeout(() => setPixPodeVerificar(true), PIX_VERIFICACAO_MANUAL_MS);
  };

  // Consulta o status do Pix (polling automático ou verificação manual)
  const consultarPix = async (pixId, label, manual = false) => {
    try {
      const res = await api.get(`/api/point/pix/${pixId}`);
      const status = res.data.status;
      setPixStatus(status);
      if (status === 'processed') {
        if (pixFinalizandoRef.current) return;
        pixFinalizandoRef.current = true;
        pararMonitoramentoPix();
        try {
          await concluirVendaPix(pixId, label);
        } finally {
          pixFinalizandoRef.current = false;
        }
      } else if (['canceled', 'failed', 'expired'].includes(status)) {
        pararMonitoramentoPix();
        saquePendenteRef.current = null;
        Alert.alert('Pix', 'Pagamento não concluído: ' + status);
        setPixVisible(false);
      } else if (manual) {
        Alert.alert(
          'Pix',
          'O pagamento ainda não foi identificado. Confirme com o cliente se o Pix foi concluído e consulte novamente em instantes.'
        );
      }
    } catch (error) {
      if (manual) {
        Alert.alert('Erro', error.response?.data?.error || 'Não foi possível consultar o Pix agora.');
      } else {
        console.error('Erro ao consultar Pix:', error);
      }
    }
  };

  const iniciarPollingPix = (pixId, amount, label) => {
    if (pixPollRef.current) clearInterval(pixPollRef.current);
    pixPollRef.current = setInterval(() => consultarPix(pixId, label), 3000);
  };

  const verificarPixManual = async () => {
    if (!pixOrderIdRef.current || verificandoPix) return;
    setVerificandoPix(true);
    try {
      await consultarPix(pixOrderIdRef.current, pixLabelRef.current, true);
    } finally {
      setVerificandoPix(false);
    }
  };

  const concluirVendaPix = async (pixId, label) => {
    await finalizarPagamentoAprovado(label, pixId);
  };

  const cancelarPix = () => {
    pararMonitoramentoPix();
    saquePendenteRef.current = null;
    setPixVisible(false);
    setPixData(null);
  };

  // Sair não cancela a cobrança nem finaliza a venda: exige confirmação
  const confirmarSaidaPix = () => {
    Alert.alert(
      'Sair do pagamento Pix?',
      'O Pix já foi gerado. Se sair agora, a venda NÃO será finalizada nem cancelada e um pagamento feito depois não será registrado automaticamente.',
      [
        { text: 'Continuar aguardando', style: 'cancel' },
        { text: 'Sair mesmo assim', style: 'destructive', onPress: cancelarPix },
      ]
    );
  };

  // Mantém a seção de saque no topo do modal para não ficar atrás do teclado
  const rolarParaSaque = () => {
    setTimeout(() => {
      checkoutScrollRef.current?.scrollTo({
        y: Math.max(0, saqueSecaoYRef.current - 8),
        animated: true,
      });
    }, 350);
  };

  const produtosFiltrados = produtos.filter((p) =>
    contemTexto(p.name, busca)
  );

  const subtotal = calcularSubtotal();
  const desconto = calcularDesconto(subtotal);
  const descontoSaqueVenda = calcularDescontoSaqueVenda(subtotal);
  const descontoProdutos = desconto - descontoSaqueVenda;
  const totalFinal = subtotal - descontoProdutos;
  const tipoSel = tipoForma(formaSelecionada);
  const saqueVendaNum = parseFloat(saqueVendaValor) || 0;
  const saqueVendaFee = Math.max(0, saqueFeeBruta() - descontoSaqueVenda);
  const valorCobrado = totalFinal + saqueVendaNum + saqueVendaFee;
  const somaPagamentos = somaDividida();
  const valorEmDinheiro = dividirPagamento
    ? pagamentosValidos().filter((p) => tipoForma(p.forma) === 'dinheiro').reduce((s, p) => s + p.valor, 0)
    : valorCobrado;

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.header}>
        {navigation.canGoBack() && (
          <Appbar.BackAction onPress={() => navigation.goBack()} color="#fff" />
        )}
        <Appbar.Content title="PDV - Ponto de Venda" titleStyle={styles.headerTitle} />
        {!navigation.canGoBack() && (
          <Appbar.Action icon="view-grid" onPress={() => navigation.navigate('Home')} color="#fff" />
        )}
        {!navigation.canGoBack() && (
          <Appbar.Action icon="logout" onPress={requestSignOut} color="#fff" />
        )}
      </Appbar.Header>

      {/* Abas de sub-módulos (ações) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.subTabBar}
        contentContainerStyle={styles.subTabBarContent}
      >
        <Chip
          selected={subTab === 'venda'}
          onPress={() => setSubTab('venda')}
          style={styles.subTabChip}
          icon="cart"
        >
          Venda
        </Chip>
        <Chip
          selected={subTab === 'add'}
          onPress={() => {
            setSubTab('add');
            carregarOrigens();
            carregarOrigemSaldos();
          }}
          style={styles.subTabChip}
          icon="plus-box"
        >
          ADD
        </Chip>
        <Chip
          selected={subTab === 'vale'}
          onPress={() => {
            setSubTab('vale');
            carregarOrigens();
            carregarOrigemSaldos();
          }}
          style={styles.subTabChip}
          icon="cash-minus"
        >
          Vale
        </Chip>
        <Chip
          selected={subTab === 'premio'}
          onPress={() => {
            setSubTab('premio');
            carregarOrigemSaldos();
          }}
          style={styles.subTabChip}
          icon="trophy"
        >
          Prêmio
        </Chip>
        <Chip
          selected={subTab === 'comandas'}
          onPress={() => {
            setSubTab('comandas');
            carregarComandas();
          }}
          style={styles.subTabChip}
          icon="receipt"
        >
          Comandas
        </Chip>
        <Chip
          selected={subTab === 'saque'}
          onPress={() => setSubTab('saque')}
          style={styles.subTabChip}
          icon="cash-multiple"
        >
          Saque
        </Chip>
        <Chip
          selected={subTab === 'pedidos'}
          onPress={() => {
            setSubTab('pedidos');
            if (pedidosTab === 'online') carregarPedidosOnline();
            else carregarUltimosPedidos();
          }}
          style={styles.subTabChip}
          icon="history"
        >
          Pedidos
        </Chip>
        {isAdmin && (
          <Chip
            selected={subTab === 'config'}
            onPress={() => {
              setSubTab('config');
              carregarCupons();
            }}
            style={styles.subTabChip}
            icon="cog"
          >
            Config. Venda
          </Chip>
        )}
      {isAdmin && (
        <Chip
          selected={subTab === 'caixa'}
          onPress={abrirCaixaTab}
          style={styles.subTabChip}
          icon="cash-register"
        >
          Caixa
        </Chip>
      )}
      </ScrollView>

      {subTab === 'venda' && (
      <View style={styles.content}>
        <View style={[styles.leftPanel, carrinho.length > 0 && styles.leftPanelComCarrinho]}>
          <TextInput
            label="Buscar produto"
            value={busca}
            onChangeText={setBusca}
            mode="outlined"
            style={styles.searchInput}
            left={<TextInput.Icon icon="magnify" />}
          />

          <ScrollView style={styles.produtosList}>
            {carregandoProdutos && produtos.length === 0 && (
              <View style={styles.loadingBox}>
                <ActivityIndicator size="large" color="#2196F3" />
                <Text style={styles.loadingTexto}>Carregando produtos...</Text>
              </View>
            )}
            {(() => {
              // Agrupa produtos pelo productId (mesmo produto, unidades diferentes)
              const groups = {};
              produtosFiltrados.forEach((p) => {
                const key = p.productId != null ? `prod-${p.productId}` : `solo-${p.id}`;
                if (!groups[key]) groups[key] = [];
                groups[key].push(p);
              });

              return Object.entries(groups).map(([key, items]) => {
                if (items.length === 1) {
                  const produto = items[0];
                  return (
                    <Card key={produto.id} style={styles.produtoCard}>
                      <Card.Content style={styles.produtoCardContent}>
                        <View style={styles.produtoInfo}>
                          <View style={styles.produtoTexto}>
                            <Text style={styles.produtoNome}>{produto.name}</Text>
                            {produto.quantity <= 0 && hasConversionSibling(produto) && (
                              <Text style={styles.badgeConversao}>↩ Sob conversão</Text>
                            )}
                            <Text style={styles.produtoUnidade}>
                              {rotuloUnidade(produto)} · estoque: {produto.quantity}
                            </Text>
                            <Text style={styles.produtoPreco}>
                              R$ {formatarValor(produto.value || 0)}
                            </Text>
                          </View>
                          <IconButton
                            icon="plus"
                            mode="contained"
                            size={18}
                            disabled={produto.quantity <= 0 && !hasConversionSibling(produto)}
                            onPress={() => adicionarAoCarrinho(produto)}
                          />
                        </View>
                      </Card.Content>
                    </Card>
                  );
                }

                // Múltiplas unidades — mostra seletor de unidade
                const selectedId = selectedProductUnits[key] ?? items[0].id;
                const selecionado = items.find((i) => i.id === selectedId) || items[0];
                return (
                  <Card key={key} style={styles.produtoCard}>
                    <Card.Content style={styles.produtoCardContent}>
                      <View style={styles.produtoInfo}>
                        <View style={styles.produtoTexto}>
                          <Text style={styles.produtoNome}>{selecionado.name}</Text>
                          {selecionado.quantity <= 0 && hasConversionSibling(selecionado) && (
                            <Text style={styles.badgeConversao}>↩ Sob conversão</Text>
                          )}
                          <Text style={styles.produtoUnidade}>
                            {rotuloUnidade(selecionado)} · estoque: {selecionado.quantity}
                          </Text>
                          <Text style={styles.produtoPreco}>
                            R$ {formatarValor(selecionado.value || 0)}
                          </Text>
                        </View>
                        <IconButton
                          icon="plus"
                          mode="contained"
                          size={18}
                          disabled={selecionado.quantity <= 0 && !hasConversionSibling(selecionado)}
                          onPress={() => adicionarAoCarrinho(selecionado)}
                        />
                      </View>
                      <View style={styles.unitOptionsRow}>
                        {items.map((item) => {
                          const ativo = selectedId === item.id;
                          const esgotado = item.quantity <= 0;
                          return (
                            <Chip
                              key={item.id}
                              compact
                              selected={ativo}
                              onPress={() =>
                                setSelectedProductUnits((prev) => ({ ...prev, [key]: item.id }))
                              }
                              style={[
                                styles.unitOptionChip,
                                ativo && styles.unitOptionChipActive,
                                esgotado && styles.unitOptionChipOut,
                              ]}
                              textStyle={styles.unitOptionChipText}
                            >
                              {rotuloUnidade(item)} · R$ {formatarValor(item.value || 0)}
                              {esgotado ? ' ✕' : ''}
                            </Chip>
                          );
                        })}
                      </View>
                    </Card.Content>
                  </Card>
                );
              });
            })()}
          </ScrollView>
        </View>

        <View style={[styles.rightPanel, carrinho.length > 0 && styles.rightPanelComCarrinho]}>
          <Card style={styles.carrinhoCard} contentStyle={styles.carrinhoCardInner}>
            <Card.Title
              title={`Carrinho (${carrinho.length})`}
              titleStyle={{ color: '#fff', fontSize: 15 }}
              style={{ minHeight: 40 }}
            />
            <Divider />
            <Card.Content style={styles.carrinhoCardContent}>
              {carrinho.length === 0 ? (
                <Text style={styles.carrinhoVazio}>Carrinho vazio</Text>
              ) : (
                <ScrollView style={styles.carrinhoLista}>
                  {carrinho.map((item) => (
                    <View key={item.compostoKey} style={styles.carrinhoItem}>
                      <View style={styles.carrinhoItemInfo}>
                        <Text style={styles.carrinhoItemNome}>
                          {item.name} ({item.unit})
                        </Text>
                        <Text style={styles.carrinhoItemPreco}>
                          R$ {formatarValor(item.value * item.quantidade)}
                        </Text>
                      </View>
                      {item.composicaoLabel ? (
                        <Text style={styles.carrinhoItemComp}>{item.composicaoLabel}</Text>
                      ) : null}
                      <View style={styles.carrinhoItemControls}>
                        <IconButton
                          icon="minus"
                          size={20}
                          onPress={() => removerDoCarrinho(item)}
                        />
                        <Text style={styles.quantidade}>{item.quantidade}</Text>
                        <IconButton
                          icon="plus"
                          size={20}
                          onPress={() => incrementarCarrinho(item)}
                        />
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}
            </Card.Content>
          </Card>

          <Card style={styles.totalCard}>
            <Card.Content style={styles.totalCardContent}>
              <Text style={styles.totalLabel}>Total:</Text>
              <Text style={styles.totalValor}>R$ {formatarValor(subtotal)}</Text>
            </Card.Content>
          </Card>

          <Button
            mode="contained"
            onPress={abrirCheckout}
            loading={loading}
            disabled={loading || carrinho.length === 0}
            style={styles.finalizarButton}
            icon="cash-register"
          >
            Finalizar Venda
          </Button>
        </View>
      </View>
      )}

      {/* Sub-módulo: Comandas */}
      {subTab === 'comandas' && (
        <ScrollView style={styles.subModuloContainer}>
          <View style={styles.subModuloHeader}>
            <Text style={styles.subModuloTitulo}>Comandas pendentes</Text>
            <IconButton icon="refresh" iconColor="#fff" onPress={carregarComandas} />
          </View>
          {loadingComandas ? (
            <ActivityIndicator size="large" color="#2196F3" style={{ marginTop: 24 }} />
          ) : comandas.length === 0 ? (
            <Text style={styles.subModuloVazio}>Nenhuma comanda pendente.</Text>
          ) : (
            comandas.map((cliente) => (
              <Card key={cliente.id} style={styles.comandaCard}>
                <Card.Content>
                  <View style={styles.comandaClienteHeader}>
                    <Text style={styles.comandaCliente}>{cliente.name}</Text>
                    <Text style={styles.comandaClienteTotal}>
                      Em aberto: R$ {formatarValor(cliente.totalComandas || 0)}
                    </Text>
                  </View>
                  {(cliente.comandas || []).map((comanda) => (
                    <View key={comanda.id} style={styles.comandaSubCard}>
                      <View style={styles.comandaSubTop}>
                        <Text style={styles.comandaSubId}>#{comanda.id}</Text>
                        <Text style={styles.comandaSubValor}>
                          R$ {formatarValor(comanda.total || 0)}
                        </Text>
                      </View>
                      <Text style={styles.comandaInfo}>
                        {(comanda.items || []).length} item(ns)
                        {(comanda.items || []).length > 0
                          ? ` · ${(comanda.items || [])
                              .map((i) => `${i.quantity}x ${i.productName}`)
                              .join(', ')}`
                          : ''}
                      </Text>
                      <View style={styles.comandaAcoes}>
                        <Button
                          mode="outlined"
                          icon="plus"
                          compact
                          textColor="#2196F3"
                          onPress={() => abrirAddItemComanda(comanda, cliente.name)}
                          style={styles.comandaAcaoBtn}
                        >
                          Adicionar itens
                        </Button>
                        <Button
                          mode="contained"
                          icon="cash"
                          compact
                          onPress={() => iniciarPagamentoComanda(comanda, cliente.name)}
                          style={[styles.comandaPagarBtn, styles.comandaAcaoBtn]}
                        >
                          Pagar comanda
                        </Button>
                      </View>
                    </View>
                  ))}
                </Card.Content>
              </Card>
            ))
          )}
        </ScrollView>
      )}

      {/* Sub-módulo: Saque */}
      {subTab === 'saque' && (
        <ScrollView style={styles.subModuloContainer}>
          <Text style={styles.subModuloTitulo}>Saque (troco via máquina)</Text>
          <Card style={styles.saqueCard}>
            <Card.Content>
              <TextInput
                label="Valor do saque (R$)"
                mode="outlined"
                keyboardType="numeric"
                value={saqueValor}
                onChangeText={setSaqueValor}
                style={styles.saqueInput}
              />
              <Text style={styles.saqueInfo}>Taxa: {taxaSaque}%</Text>
              {parseFloat(saqueValor) > 0 && (
                <Text style={styles.saqueInfo}>
                  Cobrar na máquina: R$ {formatarValor(saqueCobrarMaquina)} (taxa R$ {formatarValor(saqueTaxaValor)}
                  {saqueDescontoNum > 0 ? `, desconto R$ ${formatarValor(saqueDescontoNum)}` : ''})
                </Text>
              )}

              <Text style={styles.secaoLabel}>Desconto na taxa (opcional)</Text>
              <View style={styles.descontoRow}>
                <Chip
                  selected={saqueDescontoTipo === 'VALOR'}
                  onPress={() => { setSaqueDescontoTipo('VALOR'); setSaqueDescontoValor(''); }}
                  style={styles.chip}
                >
                  R$
                </Chip>
                <Chip
                  selected={saqueDescontoTipo === 'PERCENTUAL'}
                  onPress={() => { setSaqueDescontoTipo('PERCENTUAL'); setSaqueDescontoValor(''); }}
                  style={styles.chip}
                >
                  %
                </Chip>
                <TextInput
                  mode="outlined"
                  dense
                  keyboardType="numeric"
                  value={saqueDescontoValor}
                  onChangeText={setSaqueDescontoValor}
                  placeholder="0"
                  style={styles.descontoInput}
                />
              </View>

              <Text style={styles.secaoLabel}>Forma de pagamento</Text>
              <View style={styles.formasContainer}>
                {formasSaque.map((forma) => (
                  <Chip
                    key={forma.id}
                    selected={saqueFormaId === forma.id}
                    onPress={() => setSaqueFormaId(forma.id)}
                    style={styles.formaChip}
                    showSelectedCheck
                  >
                    {forma.nome}
                  </Chip>
                ))}
              </View>

              <TextInput
                label="Observação (opcional)"
                mode="outlined"
                value={saqueObs}
                onChangeText={setSaqueObs}
                style={styles.saqueInput}
              />

              <Button
                mode="contained"
                icon="cash-multiple"
                onPress={confirmarSaque}
                loading={savingSaque}
                disabled={savingSaque}
                style={styles.saqueButton}
              >
                Registrar saque
              </Button>
            </Card.Content>
          </Card>
        </ScrollView>
      )}

      {/* Sub-módulo: ADD (adicionar ao caixa) */}
      {subTab === 'add' && (
        <ScrollView style={styles.subModuloContainer}>
          <Text style={styles.subModuloTitulo}>Adicionar dinheiro ao caixa</Text>
          {origemSaldos.length > 0 && (
            <View style={styles.saldosRow}>
              {origemSaldos.map((s) => (
                <View key={s.id || s.nome} style={styles.saldoChip}>
                  <Text style={styles.saldoNome}>{s.nome}</Text>
                  <Text style={styles.saldoValor}>R$ {formatarValor(s.saldo ?? s.valor ?? 0)}</Text>
                </View>
              ))}
            </View>
          )}
          <Card style={styles.saqueCard}>
            <Card.Content>
              <TextInput
                label="Valor total (R$)"
                mode="outlined"
                keyboardType="numeric"
                value={addValorTotal}
                onChangeText={setAddValorTotal}
                style={styles.saqueInput}
              />
              <Text style={styles.secaoLabel}>Origens</Text>
              <OrigemRows origens={addOrigens} setOrigens={setAddOrigens} origensDisponiveis={origensDisponiveis} />
              <Text
                style={[
                  styles.saqueInfo,
                  Math.abs(somaOrigens(addOrigens) - (parseFloat(addValorTotal) || 0)) < 0.01
                    ? styles.somaOk
                    : styles.somaErro,
                ]}
              >
                Soma das origens: R$ {formatarValor(somaOrigens(addOrigens))}
              </Text>
              <TextInput
                label="Observação (opcional)"
                mode="outlined"
                value={addObs}
                onChangeText={setAddObs}
                style={styles.saqueInput}
              />
              <Button
                mode="contained"
                icon="plus-box"
                onPress={confirmarAdd}
                loading={savingAdd}
                disabled={savingAdd}
                style={styles.saqueButton}
              >
                Adicionar ao caixa
              </Button>
            </Card.Content>
          </Card>
        </ScrollView>
      )}

      {/* Sub-módulo: Vale (retirada do caixa) */}
      {subTab === 'vale' && (
        <ScrollView style={styles.subModuloContainer}>
          <Text style={styles.subModuloTitulo}>Vale / Retirada do caixa</Text>
          {origemSaldos.length > 0 && (
            <View style={styles.saldosRow}>
              {origemSaldos.map((s) => (
                <View key={s.id || s.nome} style={styles.saldoChip}>
                  <Text style={styles.saldoNome}>{s.nome}</Text>
                  <Text style={styles.saldoValor}>R$ {formatarValor(s.saldo ?? s.valor ?? 0)}</Text>
                </View>
              ))}
            </View>
          )}
          <Card style={styles.saqueCard}>
            <Card.Content>
              <TextInput
                label="Valor do vale (R$)"
                mode="outlined"
                keyboardType="numeric"
                value={valeValorTotal}
                onChangeText={setValeValorTotal}
                style={styles.saqueInput}
              />
              <Text style={styles.secaoLabel}>Origens (de onde sai o dinheiro)</Text>
              <OrigemRows origens={valeOrigens} setOrigens={setValeOrigens} origensDisponiveis={origensDisponiveis} />
              <Text style={styles.saqueInfo}>
                Soma dos destinos: R$ {formatarValor(somaOrigens(valeOrigens))}
              </Text>
              <TextInput
                label="Observação (opcional)"
                mode="outlined"
                value={valeObs}
                onChangeText={setValeObs}
                style={styles.saqueInput}
              />
              <Button
                mode="contained"
                icon="cash-minus"
                onPress={confirmarVale}
                loading={savingVale}
                disabled={savingVale}
                style={[styles.saqueButton, { backgroundColor: '#e53935' }]}
              >
                Registrar vale
              </Button>
            </Card.Content>
          </Card>
        </ScrollView>
      )}

      {/* Sub-módulo: Prêmio */}
      {subTab === 'premio' && (
        <ScrollView style={styles.subModuloContainer}>
          <Text style={styles.subModuloTitulo}>Registrar prêmio</Text>
          <Text style={styles.stepIndicator}>Etapa {premioStep} de 3</Text>
          <Card style={styles.saqueCard}>
            <Card.Content>
              {premioStep === 1 && (
                <>
                  <Text style={styles.saqueInfo}>
                    Anexe a foto que comprova o ganho do cliente na máquina.
                  </Text>
                  {premioImagem1 ? (
                    <View>
                      <Image source={{ uri: premioImagem1 }} style={styles.premioPreview} resizeMode="contain" />
                      <Button mode="text" textColor="#ff6b6b" onPress={() => setPremioImagem1(null)}>
                        Remover imagem
                      </Button>
                    </View>
                  ) : (
                    <Button
                      mode="outlined"
                      icon="camera"
                      onPress={() => anexarImagemPremio(setPremioImagem1)}
                      textColor="#2196F3"
                      style={{ marginTop: 8 }}
                    >
                      Anexar comprovante do ganho
                    </Button>
                  )}
                  <Button
                    mode="contained"
                    onPress={() => premioAvancar(2)}
                    disabled={!premioImagem1}
                    style={styles.saqueButton}
                  >
                    Avançar
                  </Button>
                </>
              )}

              {premioStep === 2 && (
                <>
                  <Text style={styles.saqueInfo}>
                    Anexe a foto da baixa do valor no jogo, informe o valor e a(s) origem(ns).
                  </Text>
                  {premioImagem2 ? (
                    <View>
                      <Image source={{ uri: premioImagem2 }} style={styles.premioPreview} resizeMode="contain" />
                      <Button mode="text" textColor="#ff6b6b" onPress={() => setPremioImagem2(null)}>
                        Remover imagem
                      </Button>
                    </View>
                  ) : (
                    <Button
                      mode="outlined"
                      icon="camera"
                      onPress={() => anexarImagemPremio(setPremioImagem2)}
                      textColor="#2196F3"
                      style={{ marginVertical: 8 }}
                    >
                      Anexar comprovante da baixa
                    </Button>
                  )}
                  <TextInput
                    label="Valor do prêmio (R$)"
                    mode="outlined"
                    keyboardType="numeric"
                    value={premioValor}
                    onChangeText={setPremioValor}
                    style={styles.saqueInput}
                  />
                  <Text style={styles.secaoLabel}>Origens</Text>
                  <OrigemRows origens={premioOrigens} setOrigens={setPremioOrigens} origensDisponiveis={origemSaldos} />
                  <Text style={styles.saqueInfo}>
                    Soma das origens: R$ {formatarValor(somaOrigens(premioOrigens))}
                  </Text>
                  <TextInput
                    label="Observação (opcional)"
                    mode="outlined"
                    value={premioObs}
                    onChangeText={setPremioObs}
                    style={styles.saqueInput}
                  />
                  <View style={styles.premioBotoes}>
                    <Button mode="outlined" onPress={() => setPremioStep(1)} textColor="#fff">
                      Voltar
                    </Button>
                    <Button mode="contained" onPress={() => premioAvancar(3)} style={styles.confirmarButton}>
                      Avançar
                    </Button>
                  </View>
                </>
              )}

              {premioStep === 3 && (
                <>
                  <Text style={styles.saqueInfo}>Revise as informações antes de confirmar:</Text>
                  <View style={styles.premioConfirmImgs}>
                    {premioImagem1 && <Image source={{ uri: premioImagem1 }} style={styles.premioThumb} />}
                    {premioImagem2 && <Image source={{ uri: premioImagem2 }} style={styles.premioThumb} />}
                  </View>
                  <Text style={styles.resumoTexto}>Valor: R$ {formatarValor(parseFloat(premioValor) || 0)}</Text>
                  {somaOrigens(premioOrigens) > 0 && (
                    <Text style={styles.resumoTexto}>
                      Origens: R$ {formatarValor(somaOrigens(premioOrigens))}
                    </Text>
                  )}
                  {premioObs ? <Text style={styles.resumoTexto}>Obs: {premioObs}</Text> : null}
                  <View style={styles.premioBotoes}>
                    <Button mode="outlined" onPress={() => setPremioStep(2)} textColor="#fff">
                      Voltar
                    </Button>
                    <Button
                      mode="contained"
                      onPress={confirmarPremio}
                      loading={savingPremio}
                      disabled={savingPremio}
                      style={styles.confirmarButton}
                    >
                      Confirmar prêmio
                    </Button>
                  </View>
                </>
              )}
            </Card.Content>
          </Card>
        </ScrollView>
      )}

      {/* Sub-módulo: Pedidos */}
      {subTab === 'pedidos' && (
        <ScrollView style={styles.subModuloContainer}>
          <View style={styles.configSubtabs}>
            <Chip
              selected={pedidosTab === 'historico'}
              onPress={() => {
                setPedidosTab('historico');
                carregarUltimosPedidos();
              }}
              style={styles.subTabChip}
            >
              Histórico
            </Chip>
            <Chip
              selected={pedidosTab === 'online'}
              onPress={() => {
                setPedidosTab('online');
                carregarPedidosOnline();
              }}
              style={styles.subTabChip}
            >
              Online
            </Chip>
          </View>

          {pedidosTab === 'historico' && (
            <>
              <View style={styles.dataFiltroRow}>
                <TextInput
                  label="Início (AAAA-MM-DD)"
                  mode="outlined"
                  dense
                  value={pedidosDataInicio}
                  onChangeText={setPedidosDataInicio}
                  style={styles.dataInput}
                />
                <TextInput
                  label="Fim (AAAA-MM-DD)"
                  mode="outlined"
                  dense
                  value={pedidosDataFim}
                  onChangeText={setPedidosDataFim}
                  style={styles.dataInput}
                />
              </View>
              <Button mode="contained" icon="magnify" onPress={carregarUltimosPedidos} style={{ marginBottom: 12 }}>
                Buscar
              </Button>
              {loadingPedidos ? (
                <ActivityIndicator color="#2196F3" style={{ marginTop: 16 }} />
              ) : ultimosPedidos.length === 0 ? (
                <Text style={styles.subModuloVazio}>Nenhum pedido no período.</Text>
              ) : (
                ultimosPedidos.map((p) => (
                  <Card key={p.id} style={styles.comandaCard}>
                    <Card.Content>
                      <Text style={styles.comandaCliente}>
                        {p.customerName || 'Cliente'} — R$ {formatarValor(p.total || 0)}
                      </Text>
                      <Text style={styles.comandaInfo}>
                        {p.paymentMethod || ''} · {p.date ? new Date(p.date).toLocaleString('pt-BR') : ''}
                      </Text>
                      {(p.items || []).map((it, idx) => (
                        <View key={idx} style={styles.pedidoItemRow}>
                          <Text style={styles.pedidoItemNome} numberOfLines={2}>
                            {it.quantity}x {it.name || it.productName}
                            {it.unit ? ` · ${it.unit}` : ''}
                          </Text>
                          <Text style={styles.pedidoItemValor}>
                            R$ {formatarValor(it.total ?? (it.unitPrice || 0) * (it.quantity || 0))}
                          </Text>
                        </View>
                      ))}
                    </Card.Content>
                  </Card>
                ))
              )}
            </>
          )}

          {pedidosTab === 'online' && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.configSubtabs}>
                <Chip
                  selected={onlineStatusFiltro === ''}
                  onPress={() => {
                    setOnlineStatusFiltro('');
                    carregarPedidosOnline('');
                  }}
                  style={styles.subTabChip}
                >
                  Todos
                </Chip>
                {Object.keys(PEDIDO_STATUS_LABELS).map((st) => (
                  <Chip
                    key={st}
                    selected={onlineStatusFiltro === st}
                    onPress={() => {
                      setOnlineStatusFiltro(st);
                      carregarPedidosOnline(st);
                    }}
                    style={styles.subTabChip}
                  >
                    {PEDIDO_STATUS_LABELS[st]}
                  </Chip>
                ))}
              </ScrollView>
              {loadingOnline ? (
                <ActivityIndicator color="#2196F3" style={{ marginTop: 16 }} />
              ) : pedidosOnline.length === 0 ? (
                <Text style={styles.subModuloVazio}>Nenhum pedido online.</Text>
              ) : (
                pedidosOnline.map((p) => {
                  const prox = proximoStatus(p.statusPedido);
                  return (
                    <Card key={p.id} style={styles.comandaCard}>
                      <Card.Content>
                        <Text style={styles.comandaCliente}>
                          #{p.id} — {p.customerName || 'Cliente'}
                        </Text>
                        <Text style={styles.comandaInfo}>
                          R$ {formatarValor(p.total || 0)} · {PEDIDO_STATUS_LABELS[p.statusPedido] || p.statusPedido}
                        </Text>
                        {(p.items || []).map((it, idx) => (
                          <Text key={idx} style={styles.pedidoItem}>
                            {it.quantity}x {it.name}
                          </Text>
                        ))}
                        <View style={styles.pedidoAcoes}>
                          {prox && (
                            <Button
                              mode="contained"
                              compact
                              loading={atualizandoStatusId === p.id}
                              disabled={atualizandoStatusId === p.id}
                              onPress={() => atualizarStatusOnline(p.id, prox)}
                              style={styles.confirmarButton}
                            >
                              {PEDIDO_STATUS_LABELS[prox]}
                            </Button>
                          )}
                          {p.statusPedido !== 'cancelled' && p.statusPedido !== 'delivered' && (
                            <Button
                              mode="outlined"
                              compact
                              textColor="#ff6b6b"
                              onPress={() => atualizarStatusOnline(p.id, 'cancelled')}
                            >
                              Cancelar
                            </Button>
                          )}
                        </View>
                      </Card.Content>
                    </Card>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Sub-módulo: Config. Venda */}
      {subTab === 'config' && (
        <ScrollView style={styles.subModuloContainer}>
          <Text style={styles.subModuloTitulo}>Configurações de Venda</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.configSubtabs}>
            {[
              ['cupons', 'Cupons'],
              ['taxas', 'Taxas'],
              ['limites', 'Limites'],
              ['formas', 'Formas Pgto'],
              ['saque', 'Saque'],
              ['origens', 'Origens'],
            ].map(([k, label]) => (
              <Chip
                key={k}
                selected={configTab === k}
                onPress={() => {
                  setConfigTab(k);
                  if (k === 'cupons') carregarCupons();
                  if (k === 'taxas') carregarTaxas();
                  if (k === 'limites') carregarConfigLimites();
                  if (k === 'formas') carregarFormasConfig();
                  if (k === 'origens') {
                    carregarOrigens();
                    carregarOrigemSaldos();
                  }
                }}
                style={styles.subTabChip}
              >
                {label}
              </Chip>
            ))}
          </ScrollView>

          {configTab === 'cupons' && (
            <Card style={styles.saqueCard}>
              <Card.Content>
                <TextInput
                  label="Código"
                  mode="outlined"
                  dense
                  value={novoCupom.codigo}
                  onChangeText={(v) => setNovoCupom({ ...novoCupom, codigo: v })}
                  style={styles.saqueInput}
                />
                <View style={styles.tipoRow}>
                  <Chip
                    selected={novoCupom.tipo === 'PERCENTUAL'}
                    onPress={() => setNovoCupom({ ...novoCupom, tipo: 'PERCENTUAL' })}
                    style={styles.chip}
                  >
                    %
                  </Chip>
                  <Chip
                    selected={novoCupom.tipo === 'FIXO'}
                    onPress={() => setNovoCupom({ ...novoCupom, tipo: 'FIXO' })}
                    style={styles.chip}
                  >
                    R$
                  </Chip>
                  <TextInput
                    label="Valor"
                    mode="outlined"
                    dense
                    keyboardType="numeric"
                    value={novoCupom.valor}
                    onChangeText={(v) => setNovoCupom({ ...novoCupom, valor: v })}
                    style={styles.flexInput}
                  />
                </View>
                <View style={styles.tipoRow}>
                  <TextInput
                    label="Válido até (AAAA-MM-DD)"
                    mode="outlined"
                    dense
                    value={novoCupom.validoAte}
                    onChangeText={(v) => setNovoCupom({ ...novoCupom, validoAte: v })}
                    style={styles.flexInput}
                  />
                  <TextInput
                    label="Limite"
                    mode="outlined"
                    dense
                    keyboardType="numeric"
                    value={novoCupom.limiteUso}
                    onChangeText={(v) => setNovoCupom({ ...novoCupom, limiteUso: v })}
                    style={styles.smallInput}
                  />
                </View>
                <Button mode="contained" icon="plus" onPress={criarCupom} style={styles.saqueButton}>
                  Criar cupom
                </Button>
                <Divider style={styles.divider} />
                {carregandoConfig.cupons && cupons.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Carregando cupons...</Text>
                ) : cupons.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Nenhum cupom cadastrado.</Text>
                ) : (
                  cupons.map((c) => (
                    <View key={c.id} style={styles.configItemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.configItemNome}>
                          {c.codigo} {c.ativo ? '' : '(inativo)'}
                        </Text>
                        <Text style={styles.configItemSub}>
                          {c.tipo === 'PERCENTUAL' ? `${c.valor}%` : `R$ ${formatarValor(c.valor)}`}
                        </Text>
                      </View>
                      <IconButton
                        icon={c.ativo ? 'toggle-switch' : 'toggle-switch-off'}
                        iconColor={c.ativo ? '#4caf50' : '#999'}
                        onPress={() => toggleCupom(c.id, c.ativo)}
                      />
                      <IconButton icon="delete" iconColor="#ff6b6b" onPress={() => excluirCupom(c.id)} />
                    </View>
                  ))
                )}
              </Card.Content>
            </Card>
          )}

          {configTab === 'taxas' && (
            <Card style={styles.saqueCard}>
              <Card.Content>
                <TextInput
                  label="Nome da taxa"
                  mode="outlined"
                  dense
                  value={novaTaxa.nome}
                  onChangeText={(v) => setNovaTaxa({ ...novaTaxa, nome: v })}
                  style={styles.saqueInput}
                />
                <View style={styles.tipoRow}>
                  <Chip
                    selected={novaTaxa.tipo === 'PERCENTUAL'}
                    onPress={() => setNovaTaxa({ ...novaTaxa, tipo: 'PERCENTUAL' })}
                    style={styles.chip}
                  >
                    %
                  </Chip>
                  <Chip
                    selected={novaTaxa.tipo === 'FIXO'}
                    onPress={() => setNovaTaxa({ ...novaTaxa, tipo: 'FIXO' })}
                    style={styles.chip}
                  >
                    R$
                  </Chip>
                  <TextInput
                    label="Valor"
                    mode="outlined"
                    dense
                    keyboardType="numeric"
                    value={novaTaxa.valor}
                    onChangeText={(v) => setNovaTaxa({ ...novaTaxa, valor: v })}
                    style={styles.flexInput}
                  />
                </View>
                <Button mode="contained" icon="plus" onPress={criarTaxa} style={styles.saqueButton}>
                  Criar taxa
                </Button>
                <Divider style={styles.divider} />
                {carregandoConfig.taxas && taxas.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Carregando taxas...</Text>
                ) : taxas.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Nenhuma taxa cadastrada.</Text>
                ) : (
                  taxas.map((t) => (
                    <View key={t.id} style={styles.configItemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.configItemNome}>
                          {t.nome} {t.ativo ? '' : '(inativa)'}
                        </Text>
                        <Text style={styles.configItemSub}>
                          {t.tipo === 'PERCENTUAL' ? `${t.valor}%` : `R$ ${formatarValor(t.valor)}`}
                        </Text>
                      </View>
                      <IconButton
                        icon={t.ativo ? 'toggle-switch' : 'toggle-switch-off'}
                        iconColor={t.ativo ? '#4caf50' : '#999'}
                        onPress={() => toggleTaxa(t.id, t.ativo)}
                      />
                      <IconButton icon="delete" iconColor="#ff6b6b" onPress={() => excluirTaxa(t.id)} />
                    </View>
                  ))
                )}
              </Card.Content>
            </Card>
          )}

          {configTab === 'limites' && (
            <Card style={styles.saqueCard}>
              <Card.Content>
                {carregandoConfig.limites && configLimites.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Carregando configurações...</Text>
                ) : configLimites.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Nenhuma configuração.</Text>
                ) : (
                  configLimites.map((cfg) => (
                    <View key={cfg.chave} style={styles.limiteRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.configItemNome}>{cfg.descricao || cfg.chave}</Text>
                        <TextInput
                          mode="outlined"
                          dense
                          keyboardType="numeric"
                          value={limiteEdits[cfg.chave] ?? String(cfg.valor ?? '')}
                          onChangeText={(v) => setLimiteEdits({ ...limiteEdits, [cfg.chave]: v })}
                          style={styles.saqueInput}
                        />
                      </View>
                      <IconButton
                        icon="content-save"
                        iconColor="#4caf50"
                        onPress={() =>
                          salvarLimite(cfg.chave, limiteEdits[cfg.chave] ?? String(cfg.valor ?? ''), cfg.descricao)
                        }
                      />
                    </View>
                  ))
                )}
              </Card.Content>
            </Card>
          )}

          {configTab === 'formas' && (
            <Card style={styles.saqueCard}>
              <Card.Content>
                <View style={styles.tipoRow}>
                  <TextInput
                    label="Nova forma de pagamento"
                    mode="outlined"
                    dense
                    value={novaFormaNome}
                    onChangeText={setNovaFormaNome}
                    style={styles.flexInput}
                  />
                  <IconButton icon="plus" iconColor="#4caf50" onPress={criarFormaConfig} />
                </View>
                <Divider style={styles.divider} />
                {carregandoConfig.formas && formasConfig.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Carregando formas de pagamento...</Text>
                ) : formasConfig.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Nenhuma forma cadastrada.</Text>
                ) : (
                  formasConfig.map((f) => (
                    <View key={f.id} style={styles.formaConfigBlock}>
                      <View style={styles.configItemRow}>
                        <Text style={[styles.configItemNome, { flex: 1 }]}>
                          {f.nome} {f.ativo === false ? '(inativa)' : ''}
                        </Text>
                        <IconButton
                          icon={f.ativo === false ? 'toggle-switch-off' : 'toggle-switch'}
                          iconColor={f.ativo === false ? '#999' : '#4caf50'}
                          onPress={() => toggleFormaConfig(f.id, f.ativo)}
                        />
                        <IconButton icon="delete" iconColor="#ff6b6b" onPress={() => excluirFormaConfig(f.id)} />
                      </View>
                      <View style={styles.formaPointRow}>
                        <Text style={styles.formaPointLabel}>Taxa da forma (%):</Text>
                        <TextInput
                          mode="outlined"
                          dense
                          keyboardType="numeric"
                          value={taxaFormaEdits[f.id] ?? String(f.taxaPercentual ?? 0)}
                          onChangeText={(v) => setTaxaFormaEdits({ ...taxaFormaEdits, [f.id]: v })}
                          onEndEditing={() => salvarTaxaForma(f)}
                          style={styles.pointParcelasInput}
                        />
                      </View>
                      <View style={styles.formaPointRow}>
                        <Checkbox.Android
                          status={f.pointEnabled ? 'checked' : 'unchecked'}
                          color="#2196F3"
                          disabled={!pointConfig?.tokenConfigured}
                          onPress={() => togglePointForma(f.id, 'pointEnabled', !f.pointEnabled)}
                        />
                        <Text style={styles.formaPointLabel}>
                          Maquininha (Point){!pointConfig?.tokenConfigured ? ' — indisponível' : ''}
                        </Text>
                      </View>
                      {f.pointEnabled && (
                        <View style={styles.formaPointPickerWrap}>
                          <Picker
                            selectedValue={f.pointType || ''}
                            onValueChange={(v) => togglePointForma(f.id, 'pointType', v || null)}
                            style={styles.formaPointPicker}
                            dropdownIconColor="#fff"
                          >
                            <Picker.Item label="Cliente escolhe no terminal" value="" color="#000" />
                            <Picker.Item label="Crédito" value="credit_card" color="#000" />
                            <Picker.Item label="Débito" value="debit_card" color="#000" />
                            <Picker.Item label="Pix (QR na tela)" value="pix_online" color="#000" />
                          </Picker>
                        </View>
                      )}
                      <Divider style={styles.formaConfigDivider} />
                    </View>
                  ))
                )}

                {/* Maquininha Mercado Pago Point */}
                <Divider style={styles.divider} />
                <Text style={styles.pointConfigTitulo}>Maquininha Mercado Pago Point</Text>
                <Button
                  mode="outlined"
                  icon="stethoscope"
                  onPress={verificarIntegracaoMp}
                  textColor="#fff"
                  style={{ marginTop: 8 }}
                >
                  Verificar integração
                </Button>
                {!pointConfig?.tokenConfigured ? (
                  <Text style={styles.saqueInfo}>
                    A integração com a maquininha ainda não está disponível. Verifique se o
                    token do Mercado Pago (MP_ACCESS_TOKEN) foi configurado no servidor.
                  </Text>
                ) : (
                  <>
                    <Button
                      mode="contained"
                      icon="magnify"
                      onPress={buscarMaquininhas}
                      loading={loadingPointTerminals}
                      disabled={loadingPointTerminals}
                      style={{ marginTop: 8 }}
                    >
                      Buscar maquininhas
                    </Button>
                    <Text style={styles.pointTerminalAtual}>
                      Terminal atual:{' '}
                      <Text style={styles.pointTerminalAtualId}>
                        {pointConfig.terminal_id || 'não definido'}
                      </Text>
                    </Text>

                    {pointTerminals.map((t) => {
                      const selecionado = pointConfig.terminal_id === t.id;
                      return (
                        <View
                          key={t.id}
                          style={[
                            styles.pointTerminalRow,
                            selecionado && styles.pointTerminalRowSel,
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={styles.pointTerminalId}>{t.id}</Text>
                            <Text style={styles.pointTerminalModo}>
                              Modo: {t.operating_mode || '-'}
                            </Text>
                          </View>
                          <View style={styles.pointTerminalAcoes}>
                            <Button
                              mode={selecionado ? 'contained' : 'outlined'}
                              compact
                              disabled={savingPointConfig}
                              onPress={() => salvarPointConfig({ terminal_id: t.id })}
                              textColor={selecionado ? undefined : '#fff'}
                            >
                              {selecionado ? '✓ Selecionado' : 'Selecionar'}
                            </Button>
                            {t.operating_mode !== 'PDV' && (
                              <Button
                                mode="text"
                                compact
                                onPress={() => setPointTerminalMode(t.id, 'PDV')}
                              >
                                Ativar modo PDV
                              </Button>
                            )}
                          </View>
                        </View>
                      );
                    })}

                    <View style={styles.formaPointRow}>
                      <Checkbox.Android
                        status={
                          pointConfig.print_on_terminal === 'seller_ticket'
                            ? 'checked'
                            : 'unchecked'
                        }
                        color="#2196F3"
                        onPress={() =>
                          salvarPointConfig({
                            print_on_terminal:
                              pointConfig.print_on_terminal === 'seller_ticket'
                                ? 'no_ticket'
                                : 'seller_ticket',
                          })
                        }
                      />
                      <Text style={styles.formaPointLabel}>
                        Imprimir comprovante no terminal
                      </Text>
                    </View>

                    <View style={styles.pointParcelasRow}>
                      <Text style={styles.formaPointLabel}>Parcelas padrão (crédito):</Text>
                      <TextInput
                        mode="outlined"
                        dense
                        keyboardType="number-pad"
                        value={String(pointConfig.default_installments || 1)}
                        onChangeText={(v) =>
                          setPointConfig({
                            ...pointConfig,
                            default_installments: parseInt(v, 10) || 1,
                          })
                        }
                        onBlur={() =>
                          salvarPointConfig({
                            default_installments: pointConfig.default_installments || 1,
                          })
                        }
                        style={styles.pointParcelasInput}
                      />
                    </View>
                  </>
                )}
              </Card.Content>
            </Card>
          )}

          {configTab === 'saque' && (
            <Card style={styles.saqueCard}>
              <Card.Content>
                <Text style={styles.configItemNome}>Taxa de saque atual: {taxaSaque}%</Text>
                <Text style={styles.saqueInfo}>
                  Ex.: cliente quer R$ 40,00 → cobra R$ {formatarValor(40 + 40 * (taxaSaque / 100))} na máquina.
                </Text>
                <TextInput
                  label="Nova taxa (%)"
                  mode="outlined"
                  keyboardType="numeric"
                  value={taxaSaqueInput}
                  onChangeText={setTaxaSaqueInput}
                  style={styles.saqueInput}
                />
                <Button
                  mode="contained"
                  icon="content-save"
                  onPress={salvarTaxaSaque}
                  loading={savingTaxaSaque}
                  disabled={savingTaxaSaque}
                  style={styles.saqueButton}
                >
                  Salvar taxa
                </Button>
              </Card.Content>
            </Card>
          )}

          {configTab === 'origens' && (
            <>
              <View style={styles.saldosRow}>
                {origemSaldos.map((s) => (
                  <View key={s.id || s.nome} style={styles.saldoChip}>
                    <Text style={styles.saldoNome}>{s.nome}</Text>
                    <Text style={styles.saldoValor}>R$ {formatarValor(s.saldo ?? s.valor ?? 0)}</Text>
                  </View>
                ))}
              </View>

              <Card style={styles.saqueCard}>
                <Card.Content>
                  <Text style={styles.secaoLabel}>Gerenciar origens</Text>
                  <View style={styles.tipoRow}>
                    <TextInput
                      label="Nova origem"
                      mode="outlined"
                      dense
                      value={novaOrigemNome}
                      onChangeText={setNovaOrigemNome}
                      style={styles.flexInput}
                    />
                    <IconButton icon="plus" iconColor="#4caf50" onPress={criarOrigem} />
                  </View>
                  {origensDisponiveis.map((o) => (
                    <View key={o.id || o.nome} style={styles.configItemRow}>
                      <Text style={[styles.configItemNome, { flex: 1 }]}>{o.nome}</Text>
                      <IconButton icon="delete" iconColor="#ff6b6b" onPress={() => excluirOrigem(o.id)} />
                    </View>
                  ))}
                </Card.Content>
              </Card>

              <Card style={styles.saqueCard}>
                <Card.Content>
                  <Text style={styles.secaoLabel}>Movimentar origem</Text>
                  <View style={styles.origemPickerWrap}>
                    <Picker
                      selectedValue={origemMovNome}
                      onValueChange={setOrigemMovNome}
                      dropdownIconColor="#fff"
                      style={styles.origemPicker}
                    >
                      <Picker.Item label="Selecione a origem..." value="" color="#999" />
                      {origensDisponiveis.map((o) => (
                        <Picker.Item key={o.id || o.nome} label={o.nome} value={o.nome} />
                      ))}
                    </Picker>
                  </View>
                  <View style={styles.tipoRow}>
                    {['ENTRADA', 'SAIDA', 'AJUSTE'].map((tp) => (
                      <Chip
                        key={tp}
                        selected={origemMovTipo === tp}
                        onPress={() => setOrigemMovTipo(tp)}
                        style={styles.chip}
                      >
                        {tp}
                      </Chip>
                    ))}
                  </View>
                  <TextInput
                    label="Valor (R$)"
                    mode="outlined"
                    dense
                    keyboardType="numeric"
                    value={origemMovValor}
                    onChangeText={setOrigemMovValor}
                    style={styles.saqueInput}
                  />
                  <TextInput
                    label="Descrição (opcional)"
                    mode="outlined"
                    dense
                    value={origemMovDesc}
                    onChangeText={setOrigemMovDesc}
                    style={styles.saqueInput}
                  />
                  <Button mode="contained" icon="cash-sync" onPress={origemMovimentar} style={styles.saqueButton}>
                    Registrar movimentação
                  </Button>
                </Card.Content>
              </Card>

              <Card style={styles.saqueCard}>
                <Card.Content>
                  <Text style={styles.secaoLabel}>Transferir entre origens</Text>
                  <View style={styles.origemPickerWrap}>
                    <Picker
                      selectedValue={transfFrom}
                      onValueChange={setTransfFrom}
                      dropdownIconColor="#fff"
                      style={styles.origemPicker}
                    >
                      <Picker.Item label="Origem..." value="" color="#999" />
                      {origensDisponiveis.map((o) => (
                        <Picker.Item key={o.id || o.nome} label={o.nome} value={o.nome} />
                      ))}
                    </Picker>
                  </View>
                  <View style={styles.origemPickerWrap}>
                    <Picker
                      selectedValue={transfTo}
                      onValueChange={setTransfTo}
                      dropdownIconColor="#fff"
                      style={styles.origemPicker}
                    >
                      <Picker.Item label="Destino..." value="" color="#999" />
                      {origensDisponiveis.map((o) => (
                        <Picker.Item key={o.id || o.nome} label={o.nome} value={o.nome} />
                      ))}
                    </Picker>
                  </View>
                  <TextInput
                    label="Valor (R$)"
                    mode="outlined"
                    dense
                    keyboardType="numeric"
                    value={transfValor}
                    onChangeText={setTransfValor}
                    style={styles.saqueInput}
                  />
                  <TextInput
                    label="Descrição (opcional)"
                    mode="outlined"
                    dense
                    value={transfDesc}
                    onChangeText={setTransfDesc}
                    style={styles.saqueInput}
                  />
                  <Button mode="contained" icon="bank-transfer" onPress={origemTransferir} style={styles.saqueButton}>
                    Transferir
                  </Button>
                </Card.Content>
              </Card>
            </>
          )}
        </ScrollView>
      )}

      {/* Sub-módulo: Caixa (sub-caixa diário) */}
      {subTab === 'caixa' && (
        <View style={styles.subModuloContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.caixaSubTabBar}
            contentContainerStyle={styles.subTabBarContent}
          >
            {[
              { k: 'atual', label: 'Caixa Atual', icon: 'cash' },
              { k: 'historico', label: 'Histórico', icon: 'history' },
              { k: 'gastosbar', label: 'Gastos Bar', icon: 'glass-mug-variant' },
              { k: 'origens', label: 'Origens', icon: 'layers' },
            ].map((t) => (
              <Chip
                key={t.k}
                selected={caixaSubTab === t.k}
                icon={t.icon}
                style={styles.subTabChip}
                onPress={() => {
                  setCaixaSubTab(t.k);
                  if (t.k === 'atual') carregarCaixaAtual();
                  if (t.k === 'historico') carregarCaixaHistorico();
                  if (t.k === 'gastosbar') carregarGastosBar();
                  if (t.k === 'origens') carregarOrigemSaldos();
                }}
              >
                {t.label}
              </Chip>
            ))}
          </ScrollView>

          <ScrollView style={styles.caixaContent}>
            {/* ---- CAIXA ATUAL ---- */}
            {caixaSubTab === 'atual' && (
              caixaAtual && caixaAtual.status === 'ABERTO' ? (
                <>
                  <Card style={styles.caixaCard}>
                    <Card.Content>
                      <View style={styles.caixaStatusRow}>
                        <Chip icon="door-open" style={styles.caixaBadgeAberto} textStyle={{ color: '#fff' }}>
                          ABERTO
                        </Chip>
                        <Text style={styles.caixaStatusTime}>
                          {new Date(caixaAtual.abertoEm).toLocaleString('pt-BR')}
                        </Text>
                      </View>
                      <View style={styles.caixaResumoGrid}>
                        <View style={styles.caixaResumoItem}>
                          <Text style={styles.caixaResumoLabel}>Saldo Inicial</Text>
                          <Text style={styles.caixaResumoValor}>
                            R$ {formatarValor((caixaAtual.saldoInicial || 0) + (caixaAtual.totalAdd || 0))}
                          </Text>
                        </View>
                        <View style={styles.caixaResumoItem}>
                          <Text style={styles.caixaResumoLabel}>Entradas</Text>
                          <Text style={[styles.caixaResumoValor, { color: '#4caf50' }]}>
                            R$ {formatarValor((caixaAtual.totalEntradas || 0) - (caixaAtual.totalAdd || 0))}
                          </Text>
                        </View>
                        <View style={styles.caixaResumoItem}>
                          <Text style={styles.caixaResumoLabel}>Saídas</Text>
                          <Text style={[styles.caixaResumoValor, { color: '#ff6b6b' }]}>
                            R$ {formatarValor(caixaAtual.totalSaidas || 0)}
                          </Text>
                        </View>
                        <View style={styles.caixaResumoItem}>
                          <Text style={styles.caixaResumoLabel}>Saldo Atual</Text>
                          <Text style={[styles.caixaResumoValor, { color: '#2196F3', fontSize: 18 }]}>
                            R$ {formatarValor(caixaAtual.saldoAtual || 0)}
                          </Text>
                        </View>
                      </View>
                      <Button
                        mode="contained"
                        icon="door-closed"
                        onPress={() => {
                          carregarOrigemSaldos();
                          setFecharCaixaVisible(true);
                        }}
                        style={styles.caixaBtnFechar}
                      >
                        Fechar Caixa
                      </Button>
                    </Card.Content>
                  </Card>

                  <Text style={styles.secaoLabel}>Movimentações do Caixa</Text>
                  {(caixaAtual.transacoes || []).length === 0 ? (
                    <Text style={styles.subModuloVazio}>Nenhuma movimentação registrada.</Text>
                  ) : (
                    (caixaAtual.transacoes || []).map((t) => (
                      <View key={t.id} style={styles.caixaTransacaoRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.caixaTransacaoCat}>{t.categoria}</Text>
                          {t.descricao ? (
                            <Text style={styles.caixaTransacaoDesc}>{t.descricao}</Text>
                          ) : null}
                          <Text style={styles.caixaTransacaoTime}>
                            {new Date(t.createdAt).toLocaleString('pt-BR', {
                              day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                            })}
                            {t.userName ? ` — ${t.userName}` : ''}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.caixaTransacaoValor,
                            { color: t.tipo === 'ENTRADA' ? '#4caf50' : '#ff6b6b' },
                          ]}
                        >
                          {t.tipo === 'ENTRADA' ? '+' : '-'} R$ {formatarValor(t.valor || 0)}
                        </Text>
                      </View>
                    ))
                  )}
                </>
              ) : (
                <Card style={styles.caixaCard}>
                  <Card.Content style={{ alignItems: 'center' }}>
                    <IconButton icon="door-closed" size={40} iconColor="#999" />
                    <Text style={styles.caixaFechadoTitulo}>Nenhum caixa aberto</Text>
                    {caixaAtual?.ultimoFechado ? (
                      <Text style={styles.caixaFechadoInfo}>
                        Último fechado em{' '}
                        {new Date(caixaAtual.ultimoFechado.fechadoEm).toLocaleString('pt-BR')}
                      </Text>
                    ) : null}
                    <Text style={styles.caixaFechadoInfo}>Horário de funcionamento: 17h às 06h</Text>
                    <Button
                      mode="contained"
                      icon="door-open"
                      onPress={() => setAbrirCaixaVisible(true)}
                      style={styles.caixaBtnAbrir}
                    >
                      Abrir Novo Caixa
                    </Button>
                  </Card.Content>
                </Card>
              )
            )}

            {/* ---- HISTÓRICO ---- */}
            {caixaSubTab === 'historico' && (
              caixaHistorico.length === 0 ? (
                <Text style={styles.subModuloVazio}>Nenhum registro de caixa encontrado.</Text>
              ) : (
                caixaHistorico.map((caixa) => (
                  <Card key={caixa.id} style={styles.caixaCard}>
                    <Card.Content>
                      <View style={styles.caixaStatusRow}>
                        <Chip
                          icon={caixa.status === 'ABERTO' ? 'door-open' : 'door-closed'}
                          style={caixa.status === 'ABERTO' ? styles.caixaBadgeAberto : styles.caixaBadgeFechado}
                          textStyle={{ color: '#fff', fontSize: 11 }}
                        >
                          {caixa.status}
                        </Chip>
                        <Text style={styles.caixaStatusTime}>
                          {new Date(caixa.abertoEm).toLocaleString('pt-BR', {
                            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                          })}
                          {caixa.fechadoEm
                            ? ` → ${new Date(caixa.fechadoEm).toLocaleString('pt-BR', {
                                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                              })}`
                            : ''}
                        </Text>
                      </View>
                      <View style={styles.caixaHistResumo}>
                        <Text style={styles.caixaHistItem}>Inicial: R$ {formatarValor(caixa.saldoInicial || 0)}</Text>
                        <Text style={[styles.caixaHistItem, { color: '#4caf50' }]}>Entradas: R$ {formatarValor(caixa.totalEntradas || 0)}</Text>
                        <Text style={[styles.caixaHistItem, { color: '#ff6b6b' }]}>Saídas: R$ {formatarValor(caixa.totalSaidas || 0)}</Text>
                        <Text style={[styles.caixaHistItem, { color: '#2196F3' }]}>
                          Final: R$ {formatarValor(caixa.saldoFinal ?? ((caixa.saldoInicial || 0) + (caixa.totalEntradas || 0) - (caixa.totalSaidas || 0)))}
                        </Text>
                      </View>
                      {caixa.abertoPorNome ? (
                        <Text style={styles.caixaTransacaoTime}>Aberto por: {caixa.abertoPorNome}</Text>
                      ) : null}
                      {caixa.fechadoPorNome ? (
                        <Text style={styles.caixaTransacaoTime}>Fechado por: {caixa.fechadoPorNome}</Text>
                      ) : null}
                      {caixa.observacao ? (
                        <Text style={styles.caixaTransacaoDesc}>📝 {caixa.observacao}</Text>
                      ) : null}
                    </Card.Content>
                  </Card>
                ))
              )
            )}

            {/* ---- GASTOS BAR ---- */}
            {caixaSubTab === 'gastosbar' && (
              <>
                <View style={styles.tipoRow}>
                  <Chip
                    selected={gastosBarView === 'semanas'}
                    onPress={() => setGastosBarView('semanas')}
                    style={styles.chip}
                  >
                    Por Semana
                  </Chip>
                  <Chip
                    selected={gastosBarView === 'funcionarios'}
                    onPress={() => setGastosBarView('funcionarios')}
                    style={styles.chip}
                  >
                    Por Funcionário
                  </Chip>
                </View>
                <Text style={styles.gastosBarNota}>
                  Somente visualização. Lançamentos são gerados automaticamente por vendas em Vale
                  e por vales em dinheiro no PDV.
                </Text>
                <View style={styles.dataFiltroRow}>
                  <TextInput
                    label="Início (AAAA-MM-DD)"
                    mode="outlined"
                    dense
                    value={gastosBarFiltroDataInicio}
                    onChangeText={setGastosBarFiltroDataInicio}
                    style={styles.dataInput}
                  />
                  <TextInput
                    label="Fim (AAAA-MM-DD)"
                    mode="outlined"
                    dense
                    value={gastosBarFiltroDataFim}
                    onChangeText={setGastosBarFiltroDataFim}
                    style={styles.dataInput}
                  />
                </View>
                <View style={styles.tipoRow}>
                  <Chip
                    selected={gastosBarFiltroTipo === 'todos'}
                    onPress={() => setGastosBarFiltroTipo('todos')}
                    style={styles.chip}
                  >
                    Todos
                  </Chip>
                  <Chip
                    selected={gastosBarFiltroTipo === 'PRODUTO'}
                    onPress={() => setGastosBarFiltroTipo('PRODUTO')}
                    style={styles.chip}
                  >
                    🍺 Gasto
                  </Chip>
                  <Chip
                    selected={gastosBarFiltroTipo === 'VALE'}
                    onPress={() => setGastosBarFiltroTipo('VALE')}
                    style={styles.chip}
                  >
                    💵 Vale
                  </Chip>
                  <Chip
                    selected={gastosBarFiltroTipo === 'DESCONTO'}
                    onPress={() => setGastosBarFiltroTipo('DESCONTO')}
                    style={styles.chip}
                  >
                    🏷️ Desconto
                  </Chip>
                  <Chip
                    selected={gastosBarFiltroTipo === 'PREMIO'}
                    onPress={() => setGastosBarFiltroTipo('PREMIO')}
                    style={styles.chip}
                  >
                    🎰 Prêmio
                  </Chip>
                  <Button compact mode="text" onPress={gastosBarLimparFiltros}>
                    Limpar
                  </Button>
                </View>
                {gastosBarFiltroTipo === 'PREMIO' && (
                  <Text style={styles.gastosBarNota}>
                    Prêmios de máquina são independentes: não são atribuídos a funcionários nem descontados no Ponto.
                  </Text>
                )}
                {loadingGastosBar ? (
                  <ActivityIndicator color="#2196F3" style={{ marginTop: 16 }} />
                ) : gastosBarFiltroTipo === 'PREMIO' ? (
                  renderPremiosGastosBar()
                ) : gastosBarView === 'semanas' ? (
                  gastosBarSemanasFiltradas.length === 0 ? (
                    <Text style={styles.subModuloVazio}>Nenhum gasto registrado.</Text>
                  ) : (
                    gastosBarSemanasFiltradas.map((semana, idx) => (
                      <Card key={idx} style={styles.caixaCard}>
                        <Card.Content>
                          <Text style={styles.gastosBarSemanaTitulo}>
                            📅 Semana de {new Date(semana.semana + 'T00:00:00').toLocaleDateString('pt-BR')}
                          </Text>
                          <View style={styles.gastosBarTags}>
                            {semana.totalProdutos > 0 && (
                              <Text style={styles.gastosBarTag}>🍺 R$ {formatarValor(semana.totalProdutos)}</Text>
                            )}
                            {semana.totalVales > 0 && (
                              <Text style={styles.gastosBarTag}>💵 R$ {formatarValor(semana.totalVales)}</Text>
                            )}
                            {semana.totalDescontos > 0 && (
                              <Text style={styles.gastosBarTag}>🏷️ R$ {formatarValor(semana.totalDescontos)}</Text>
                            )}
                            <Text style={[styles.gastosBarTag, { color: '#fff', fontWeight: 'bold' }]}>
                              Total: R$ {formatarValor(semana.total || 0)}
                            </Text>
                          </View>
                        </Card.Content>
                      </Card>
                    ))
                  )
                ) : gastosBarResumoFiltrado.length === 0 ? (
                  <Text style={styles.subModuloVazio}>Nenhum gasto por funcionário.</Text>
                ) : (
                  gastosBarResumoFiltrado.map((func, idx) => (
                    <Card key={idx} style={styles.caixaCard}>
                      <Card.Content>
                        <View style={styles.caixaStatusRow}>
                          <Text style={styles.gastosBarFuncNome}>👤 {func.funcionario}</Text>
                          <Text style={styles.caixaHistItem}>Total: R$ {formatarValor(func.total || 0)}</Text>
                        </View>
                        <View style={styles.gastosBarTags}>
                          <Text style={styles.gastosBarTag}>🍺 R$ {formatarValor(func.totalProdutos || 0)}</Text>
                          <Text style={styles.gastosBarTag}>💵 R$ {formatarValor(func.totalVales || 0)}</Text>
                          <Text style={styles.gastosBarTag}>🏷️ R$ {formatarValor(func.totalDescontos || 0)}</Text>
                        </View>
                      </Card.Content>
                    </Card>
                  ))
                )}
              </>
            )}

            {/* ---- ORIGENS ---- */}
            {caixaSubTab === 'origens' && (
              <>
                <View style={styles.saldosRow}>
                  {['BAG', 'MÁQUINA', 'CAIXA'].map((nome) => {
                    const og = origemSaldos.find((o) => o.nome === nome);
                    const saldo = og?.saldo ?? og?.valor ?? 0;
                    return (
                      <View key={nome} style={styles.saldoChip}>
                        <Text style={styles.saldoNome}>{nome}</Text>
                        <Text
                          style={[
                            styles.saldoValor,
                            { color: saldo < 0 ? '#ff6b6b' : saldo === 0 ? '#999' : '#4caf50' },
                          ]}
                        >
                          R$ {formatarValor(saldo)}
                        </Text>
                        <Button
                          compact
                          mode="text"
                          textColor="#2196F3"
                          onPress={() => carregarOrigemHistorico(nome)}
                        >
                          {origemHistoricoNome === nome ? 'Fechar' : 'Histórico'}
                        </Button>
                      </View>
                    );
                  })}
                </View>

                {origemHistoricoNome && (
                  <Card style={styles.caixaCard}>
                    <Card.Content>
                      <Text style={styles.secaoLabel}>Histórico — {origemHistoricoNome}</Text>
                      {loadingOrigemHistorico ? (
                        <ActivityIndicator color="#2196F3" style={{ marginTop: 8 }} />
                      ) : origemHistoricoMovs.length === 0 ? (
                        <Text style={styles.subModuloVazio}>Nenhuma movimentação registrada.</Text>
                      ) : (
                        origemHistoricoMovs.map((m) => (
                          <View key={m.id} style={styles.caixaTransacaoRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.caixaTransacaoDesc}>{m.descricao || '—'}</Text>
                              <Text style={styles.caixaTransacaoTime}>
                                {new Date(m.createdAt).toLocaleString('pt-BR', {
                                  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                                })}
                                {'  · saldo: R$ '}
                                {formatarValor(m.saldoDepois || 0)}
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.caixaTransacaoValor,
                                { color: m.tipo === 'ENTRADA' ? '#4caf50' : m.tipo === 'SAIDA' ? '#ff6b6b' : '#bbb' },
                              ]}
                            >
                              {m.tipo === 'ENTRADA' ? '+' : m.tipo === 'SAIDA' ? '-' : ''} R$ {formatarValor(m.valor || 0)}
                            </Text>
                          </View>
                        ))
                      )}
                    </Card.Content>
                  </Card>
                )}

                <Button
                  mode="outlined"
                  icon="refresh"
                  onPress={carregarOrigemSaldos}
                  style={{ marginTop: 8 }}
                >
                  Atualizar Saldos
                </Button>
              </>
            )}
          </ScrollView>
        </View>
      )}

      {/* Modal de checkout */}
      <Portal>
        <Modal
          visible={checkoutVisible}
          onDismiss={() => setCheckoutVisible(false)}
          contentContainerStyle={styles.modalContent}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalKeyboardWrap}
          >
          <ScrollView
            ref={checkoutScrollRef}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.checkoutScrollContent}
          >
            <Text style={styles.modalTitle}>
              {comandaEmPagamento ? 'Pagar Comanda' : 'Finalizar Venda'}
            </Text>
            {comandaEmPagamento && (
              <Text style={styles.comandaBanner}>
                Comanda: {comandaEmPagamento.clienteNome || comandaEmPagamento.customerName || `#${comandaEmPagamento.id}`}
              </Text>
            )}

            <View style={styles.resumoLinha}>
              <Text style={styles.resumoTexto}>Subtotal:</Text>
              <Text style={styles.resumoTexto}>R$ {formatarValor(subtotal)}</Text>
            </View>

            <Text style={styles.secaoLabel}>Desconto</Text>
            <View style={styles.descontoRow}>
              <Chip
                selected={descontoTipo === 'VALOR'}
                onPress={() => setDescontoTipo('VALOR')}
                style={styles.chip}
              >
                R$
              </Chip>
              <Chip
                selected={descontoTipo === 'PERCENTUAL'}
                onPress={() => setDescontoTipo('PERCENTUAL')}
                style={styles.chip}
              >
                %
              </Chip>
              <TextInput
                mode="outlined"
                dense
                keyboardType="numeric"
                value={descontoValor}
                onChangeText={setDescontoValor}
                placeholder="0"
                style={styles.descontoInput}
              />
            </View>

            {descontoProdutos > 0 && (
              <View style={styles.resumoLinha}>
                <Text style={styles.resumoTexto}>Desconto:</Text>
                <Text style={styles.resumoTexto}>- R$ {formatarValor(descontoProdutos)}</Text>
              </View>
            )}
            <View style={styles.resumoLinha}>
              <Text style={styles.totalModalLabel}>Total:</Text>
              <Text style={styles.totalModalValor}>R$ {formatarValor(totalFinal)}</Text>
            </View>

            <Divider style={styles.divider} />
            <Text style={styles.secaoLabel}>Forma de pagamento</Text>
            <View style={styles.formasContainer}>
              {formasPagamento
                .filter((forma) => !comandaEmPagamento || forma.valor !== 'pendente')
                .map((forma) => (
                <Chip
                  key={forma.id}
                  selected={formaSelecionada?.id === forma.id}
                  onPress={() => setFormaSelecionada(forma)}
                  disabled={dividirPagamento}
                  style={styles.formaChip}
                  showSelectedCheck
                >
                  {forma.nome}
                </Chip>
              ))}
            </View>

            {/* Pagamento dividido (mais de uma forma na mesma venda) */}
            <View style={styles.formaPointRow}>
              <Checkbox.Android
                status={dividirPagamento ? 'checked' : 'unchecked'}
                color="#2196F3"
                onPress={() => {
                  const ligar = !dividirPagamento;
                  setDividirPagamento(ligar);
                  setPagamentosDivididos([{ formaId: ligar && formaSelecionada ? String(formaSelecionada.id) : '', valor: '' }, { formaId: '', valor: '' }]);
                }}
              />
              <Text style={styles.formaPointLabel}>Dividir pagamento (mais de uma forma)</Text>
            </View>
            {dividirPagamento && (
              <View style={styles.campoEspecifico}>
                {pagamentosDivididos.map((p, i) => (
                  <View key={i} style={styles.origemRow}>
                    <View style={styles.origemPickerWrap}>
                      <Picker
                        selectedValue={p.formaId}
                        onValueChange={(v) =>
                          setPagamentosDivididos(pagamentosDivididos.map((x, idx) => (idx === i ? { ...x, formaId: v } : x)))
                        }
                        dropdownIconColor="#fff"
                        style={styles.origemPicker}
                      >
                        <Picker.Item label="Forma..." value="" color="#999" />
                        {formasPagamento
                          .filter((f) => !comandaEmPagamento || f.valor !== 'pendente')
                          .map((f) => (
                            <Picker.Item key={f.id} label={f.nome} value={String(f.id)} />
                          ))}
                      </Picker>
                    </View>
                    <TextInput
                      mode="outlined"
                      dense
                      keyboardType="numeric"
                      placeholder="0,00"
                      value={p.valor}
                      onChangeText={(v) =>
                        setPagamentosDivididos(pagamentosDivididos.map((x, idx) => (idx === i ? { ...x, valor: v } : x)))
                      }
                      style={styles.origemValorInput}
                    />
                    {pagamentosDivididos.length > 2 && (
                      <IconButton
                        icon="close"
                        size={18}
                        iconColor="#ff6b6b"
                        onPress={() => setPagamentosDivididos(pagamentosDivididos.filter((_, idx) => idx !== i))}
                      />
                    )}
                  </View>
                ))}
                <Button
                  mode="text"
                  icon="plus"
                  compact
                  textColor="#2196F3"
                  onPress={() => setPagamentosDivididos([...pagamentosDivididos, { formaId: '', valor: '' }])}
                >
                  Adicionar forma
                </Button>
                <Text style={[styles.saqueInfo, Math.abs(somaPagamentos - totalFinal) < 0.01 ? styles.somaOk : styles.somaErro]}>
                  Soma: R$ {formatarValor(somaPagamentos)} / Total: R$ {formatarValor(totalFinal)}
                </Text>
                <Text style={styles.avisoVale}>
                  Pix e maquininha, quando divididos, só são registrados: cobre o valor manualmente.
                </Text>
              </View>
            )}

            {/* Campos específicos */}
            {pagamentoUsa('dinheiro') && (
              <View style={styles.campoEspecifico}>
                <TextInput
                  label="Valor recebido"
                  mode="outlined"
                  keyboardType="numeric"
                  value={valorRecebido}
                  onChangeText={setValorRecebido}
                />
                {parseFloat(valorRecebido) > 0 && (
                  <Text style={styles.trocoTexto}>
                    Troco: R$ {formatarValor(Math.max((parseFloat(valorRecebido) || 0) - valorEmDinheiro, 0))}
                  </Text>
                )}
              </View>
            )}

            {pagamentoUsa('vale') && (
              <View style={styles.campoEspecifico}>
                <TextInput
                  label="Senha do vale"
                  mode="outlined"
                  secureTextEntry
                  value={senhaVale}
                  onChangeText={setSenhaVale}
                />
                <Text style={styles.avisoVale}>
                  Produtos serão lançados em Gastos Bar do funcionário.
                </Text>
              </View>
            )}

            {usaFiado && (
              <View style={styles.campoEspecifico}>
                <Button
                  mode="outlined"
                  icon="refresh"
                  onPress={carregarClientes}
                  loading={carregandoClientes}
                  disabled={carregandoClientes}
                  style={{ marginBottom: 8 }}
                >
                  Atualizar lista de clientes
                </Button>
                <View style={styles.novoClienteRow}>
                  <TextInput
                    label="Novo cliente"
                    mode="outlined"
                    dense
                    value={novoClienteNome}
                    onChangeText={setNovoClienteNome}
                    style={styles.novoClienteInput}
                  />
                  <Button
                    mode="contained"
                    icon="account-plus"
                    onPress={cadastrarClienteInline}
                    loading={savingCliente}
                    disabled={savingCliente}
                    compact
                  >
                    Cadastrar
                  </Button>
                </View>
                <TextInput
                  label="Buscar cliente..."
                  mode="outlined"
                  dense
                  value={clienteBusca}
                  onChangeText={setClienteBusca}
                  left={<TextInput.Icon icon="magnify" />}
                  style={{ marginBottom: 8 }}
                />
                <ScrollView style={styles.clientesLista}>
                  <RadioButton.Group
                    onValueChange={(v) => setClienteFiadoId(Number(v))}
                    value={clienteFiadoId ? String(clienteFiadoId) : ''}
                  >
                    {clientes
                      .filter((c) => contemTexto(c.name, clienteBusca))
                      .map((c) => (
                      <RadioButton.Item
                        key={c.id}
                        label={c.name}
                        value={String(c.id)}
                        labelStyle={{ color: '#fff' }}
                      />
                    ))}
                    {carregandoClientes && clientes.length === 0 && (
                      <ActivityIndicator size="small" color="#2196F3" style={{ margin: 12 }} />
                    )}
                    {!carregandoClientes && clientes.filter((c) => contemTexto(c.name, clienteBusca)).length === 0 && (
                      <Text style={styles.subModuloVazio}>Nenhum cliente encontrado.</Text>
                    )}
                  </RadioButton.Group>
                </ScrollView>
                {clienteFiadoId ? (
                  <View style={styles.comandaAcoes}>
                    <Button
                      mode="outlined"
                      icon="account-cash"
                      compact
                      textColor="#2196F3"
                      onPress={verFiadoCliente}
                      loading={carregandoDetalhe === 'fiado'}
                      disabled={!!carregandoDetalhe}
                      style={styles.comandaAcaoBtn}
                    >
                      Ver Fiado
                    </Button>
                    <Button
                      mode="outlined"
                      icon="receipt"
                      compact
                      textColor="#FFB74D"
                      onPress={verComandasCliente}
                      loading={carregandoDetalhe === 'comandas'}
                      disabled={!!carregandoDetalhe}
                      style={styles.comandaAcaoBtn}
                    >
                      Ver Comandas
                    </Button>
                  </View>
                ) : null}
                {clienteFiadoId && clientes.find((c) => c.id === clienteFiadoId) ? (
                  <Text style={[styles.gastosBarNota, { fontSize: 12, marginTop: 6 }]}>
                    Cliente: {clientes.find((c) => c.id === clienteFiadoId).name} — Débito atual: R$ {formatarValor(clientes.find((c) => c.id === clienteFiadoId).totalDebt || 0)}
                  </Text>
                ) : null}
                {comandaAbertaCliente && (
                  <Text style={[styles.gastosBarNota, { color: '#FFB74D', fontSize: 12, marginTop: 6 }]}>
                    Comanda #{comandaAbertaCliente.numero} em aberto (R$ {formatarValor(comandaAbertaCliente.total)}). Os itens serão adicionados a ela.
                  </Text>
                )}
              </View>
            )}

            {/* Venda conjunta: Compra + Saque (dinheiro em nota na máquina) */}
            {!comandaEmPagamento && (
              <View
                onLayout={(e) => {
                  saqueSecaoYRef.current = e.nativeEvent.layout.y;
                }}
              >
                <Divider style={styles.divider} />
                <Text style={styles.secaoLabel}>Saque na venda (opcional)</Text>
                <TextInput
                  label="Valor do saque (R$)"
                  mode="outlined"
                  keyboardType="numeric"
                  value={saqueVendaValor}
                  onChangeText={setSaqueVendaValor}
                  placeholder="0,00"
                  onFocus={rolarParaSaque}
                />
                {(parseFloat(saqueVendaValor) || 0) > 0 && (
                  <View style={styles.saqueVendaBox}>
                    <View style={styles.resumoLinha}>
                      <Text style={styles.totalModalLabel}>Total Carrinho:</Text>
                      <Text style={styles.totalModalLabel}>R$ {formatarValor(totalFinal)}</Text>
                    </View>
                    <Divider style={styles.saqueVendaDivider} />
                    <View style={styles.resumoLinha}>
                      <Text style={styles.resumoTexto}>Cliente recebe:</Text>
                      <Text style={styles.resumoTexto}>
                        R$ {formatarValor(parseFloat(saqueVendaValor) || 0)}
                      </Text>
                    </View>
                    <View style={styles.resumoLinha}>
                      <Text style={styles.resumoTexto}>
                        Taxa ({taxaSaque}%):
                      </Text>
                      <Text style={styles.resumoTexto}>
                        + R$ {formatarValor(saqueFeeBruta())}
                      </Text>
                    </View>
                    {descontoSaqueVenda > 0 && (
                      <View style={styles.resumoLinha}>
                        <Text style={styles.resumoTexto}>Desconto na taxa:</Text>
                        <Text style={styles.resumoTexto}>- R$ {formatarValor(descontoSaqueVenda)}</Text>
                      </View>
                    )}
                    <View style={styles.resumoLinha}>
                      <Text style={styles.totalModalLabel}>Total Saque:</Text>
                      <Text style={styles.totalModalLabel}>
                        R$ {formatarValor(saqueVendaNum + saqueVendaFee)}
                      </Text>
                    </View>
                    <Divider style={styles.saqueVendaDivider} />
                    <View style={styles.resumoLinha}>
                      <Text style={styles.totalModalLabel}>Total à cobrar:</Text>
                      <Text style={styles.totalModalValor}>
                        R$ {formatarValor(valorCobrado)}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            )}

            <View style={styles.modalBotoes}>
              <Button
                mode="contained"
                onPress={finalizarComForma}
                loading={loading}
                disabled={loading}
                style={styles.confirmarButton}
                icon="check"
              >
                Confirmar
              </Button>
              <Button
                mode="outlined"
                onPress={() => setCheckoutVisible(false)}
                textColor="#fff"
              >
                Cancelar
              </Button>
            </View>
          </ScrollView>
          </KeyboardAvoidingView>
        </Modal>

        {/* Modal: incluir itens em comanda aberta */}
        <Modal
          visible={!!comandaAdd}
          onDismiss={fecharAddItemComanda}
          contentContainerStyle={styles.modalContent}
        >
          {comandaAdd && (
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>Adicionar itens — Comanda #{comandaAdd.id}</Text>
              <Text style={styles.comandaInfo}>Cliente: {comandaAdd.clienteNome}</Text>
              <TextInput
                label="Buscar produto"
                value={comandaAddBusca}
                onChangeText={setComandaAddBusca}
                mode="outlined"
                dense
                style={styles.searchInput}
                left={<TextInput.Icon icon="magnify" />}
              />
              <ScrollView style={styles.comandaAddLista} nestedScrollEnabled>
                {(() => {
                  const termo = comandaAddBusca;
                  const lista = produtos
                    .filter((p) => contemTexto(p.name, termo))
                    .slice(0, 30);
                  if (lista.length === 0) {
                    return <Text style={styles.subModuloVazio}>Nenhum produto encontrado.</Text>;
                  }
                  return lista.map((p) => (
                    <View key={p.id} style={styles.comandaAddProdutoRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.produtoNome}>{p.name}</Text>
                        <Text style={styles.produtoUnidade}>
                          {rotuloUnidade(p)} · estoque: {p.quantity} · R$ {formatarValor(p.value || 0)}
                        </Text>
                      </View>
                      <IconButton
                        icon="plus"
                        mode="contained"
                        size={18}
                        disabled={p.quantity <= 0 && !hasConversionSibling(p)}
                        onPress={() => adicionarAoCarrinho(p, 'comanda')}
                      />
                    </View>
                  ));
                })()}
              </ScrollView>

              {comandaAddCarrinho.length > 0 && (
                <>
                  <Divider style={styles.divider} />
                  <Text style={styles.secaoLabel}>Itens a adicionar</Text>
                  {comandaAddCarrinho.map((item) => (
                    <View key={item.compostoKey} style={styles.carrinhoItem}>
                      <View style={styles.carrinhoItemInfo}>
                        <Text style={styles.carrinhoItemNome}>
                          {item.name} ({item.unit})
                        </Text>
                        <Text style={styles.carrinhoItemPreco}>
                          R$ {formatarValor(item.value * item.quantidade)}
                        </Text>
                      </View>
                      {item.composicaoLabel ? (
                        <Text style={styles.carrinhoItemComp}>{item.composicaoLabel}</Text>
                      ) : null}
                      <View style={styles.carrinhoItemControls}>
                        <IconButton
                          icon="minus"
                          size={20}
                          onPress={() => removerDoCarrinho(item, 'comanda')}
                        />
                        <Text style={styles.quantidade}>{item.quantidade}</Text>
                        <IconButton
                          icon="plus"
                          size={20}
                          onPress={() => incrementarCarrinho(item, 'comanda')}
                        />
                      </View>
                    </View>
                  ))}
                  <View style={styles.resumoLinha}>
                    <Text style={styles.totalModalLabel}>Total:</Text>
                    <Text style={styles.totalModalValor}>
                      R${' '}
                      {formatarValor(
                        comandaAddCarrinho.reduce((s, i) => s + i.value * i.quantidade, 0)
                      )}
                    </Text>
                  </View>
                </>
              )}

              <View style={styles.modalBotoes}>
                <Button
                  mode="contained"
                  onPress={confirmarAddItensComanda}
                  loading={savingComandaAdd}
                  disabled={savingComandaAdd || comandaAddCarrinho.length === 0}
                  style={styles.confirmarButton}
                  icon="check"
                >
                  Confirmar
                </Button>
                <Button mode="outlined" onPress={fecharAddItemComanda} textColor="#fff">
                  Cancelar
                </Button>
              </View>
            </ScrollView>
          )}
        </Modal>

        {/* Modal: Fiado do cliente (contas antigas pendentes) */}
        <Modal
          visible={!!fiadoDetalhe}
          onDismiss={() => setFiadoDetalhe(null)}
          contentContainerStyle={styles.modalContent}
        >
          {fiadoDetalhe && (
            <ScrollView>
              <Text style={styles.modalTitle}>Fiado — {fiadoDetalhe.name}</Text>
              <View style={styles.resumoLinha}>
                <Text style={styles.totalModalLabel}>Débito total:</Text>
                <Text style={[styles.totalModalValor, { color: '#ff6b6b' }]}>
                  R$ {formatarValor(fiadoDetalhe.totalDebt || 0)}
                </Text>
              </View>
              <Divider style={styles.divider} />
              <Text style={styles.secaoLabel}>Compras pendentes ({(fiadoDetalhe.Purchase || []).length})</Text>
              {(fiadoDetalhe.Purchase || []).length === 0 ? (
                <Text style={styles.subModuloVazio}>Nenhuma compra pendente.</Text>
              ) : (
                fiadoDetalhe.Purchase.map((p) => (
                  <View key={p.id} style={styles.comandaSubCard}>
                    <View style={styles.comandaSubTop}>
                      <Text style={styles.comandaSubId}>{p.product} · {p.quantity}</Text>
                      <Text style={styles.comandaSubValor}>R$ {formatarValor(p.total || 0)}</Text>
                    </View>
                    <Text style={styles.comandaInfo}>{formatarDataCurta(p.date)}</Text>
                  </View>
                ))
              )}
              {(fiadoDetalhe.Payment || []).length > 0 && (
                <>
                  <Text style={styles.secaoLabel}>Pagamentos realizados</Text>
                  {fiadoDetalhe.Payment.map((pay) => (
                    <View key={pay.id} style={styles.comandaSubCard}>
                      <View style={styles.comandaSubTop}>
                        <Text style={styles.comandaInfo}>{formatarDataCurta(pay.date)}</Text>
                        <Text style={[styles.comandaSubValor, { color: '#4CAF50' }]}>
                          R$ {formatarValor(pay.amount || 0)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
              <View style={styles.modalBotoes}>
                <Button mode="outlined" onPress={() => setFiadoDetalhe(null)} textColor="#fff">
                  Fechar
                </Button>
              </View>
            </ScrollView>
          )}
        </Modal>

        {/* Modal: Comandas em aberto do cliente */}
        <Modal
          visible={!!comandasDetalhe}
          onDismiss={() => setComandasDetalhe(null)}
          contentContainerStyle={styles.modalContent}
        >
          {comandasDetalhe && (
            <ScrollView>
              <Text style={styles.modalTitle}>Comandas — {comandasDetalhe.name}</Text>
              <View style={styles.resumoLinha}>
                <Text style={styles.totalModalLabel}>Total em aberto:</Text>
                <Text style={[styles.totalModalValor, { color: '#FFB74D' }]}>
                  R$ {formatarValor(comandasDetalhe.totalComandas || 0)}
                </Text>
              </View>
              <Divider style={styles.divider} />
              {(comandasDetalhe.comandas || []).length === 0 ? (
                <Text style={styles.subModuloVazio}>Nenhuma comanda em aberto.</Text>
              ) : (
                comandasDetalhe.comandas.map((comanda) => {
                  const minutos = Math.max(0, Math.floor((Date.now() - new Date(comanda.createdAt)) / 60000));
                  const horas = Math.floor(minutos / 60);
                  return (
                    <View key={comanda.id} style={styles.comandaSubCard}>
                      <View style={styles.comandaSubTop}>
                        <Text style={styles.comandaSubId}>#{comanda.id}</Text>
                        <Text style={styles.comandaSubValor}>R$ {formatarValor(comanda.total || 0)}</Text>
                      </View>
                      <Text style={styles.comandaInfo}>
                        {new Date(comanda.createdAt).toLocaleString('pt-BR', {
                          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                        })}
                        {` · aberta há ${horas}h${String(minutos % 60).padStart(2, '0')}m`}
                        {horas >= 20 ? ' ⚠ próxima de virar fiado' : ''}
                      </Text>
                      {(comanda.items || []).map((item, idx) => (
                        <Text key={item.id ?? idx} style={styles.comandaInfo}>
                          {item.quantity}x {item.productName} — R$ {formatarValor(item.total ?? (item.unitPrice || 0) * (item.quantity || 0))}
                        </Text>
                      ))}
                    </View>
                  );
                })
              )}
              <View style={styles.modalBotoes}>
                <Button mode="outlined" onPress={() => setComandasDetalhe(null)} textColor="#fff">
                  Fechar
                </Button>
              </View>
            </ScrollView>
          )}
        </Modal>

        {/* Modal de composição (produtos dose / com componentes) */}
        <Modal
          visible={!!compModalProduct}
          onDismiss={() => setCompModalProduct(null)}
          contentContainerStyle={styles.modalContent}
        >
          {compModalProduct && (
            <ScrollView>
              <Text style={styles.modalTitle}>{compModalProduct.name}</Text>
              {(() => {
                const composicoes = compModalProduct.composicoes || [];
                // Divulgação progressiva: mostra até o primeiro grupo ainda incompleto.
                const firstEmptyIdx = composicoes.findIndex(
                  (comp) => !grupoCompleto(comp)
                );
                const visibleComps =
                  firstEmptyIdx === -1
                    ? composicoes
                    : composicoes.slice(0, firstEmptyIdx + 1);
                return visibleComps.map((comp) => {
                  const usada = quotaUsada(comp);
                  const max = comp.maxOpcoes || 1;
                  return (
                  <View key={comp.id} style={styles.compGroup}>
                    <View style={styles.compGroupHeader}>
                      <Text style={styles.compGroupNome}>
                        {comp.nome}
                        {comp.obrigatorio ? ' *' : ''}
                      </Text>
                      {comp.permiteQuantidade ? (
                        <Text style={styles.compGroupMulti}>
                          {usada}/{max}
                          {comp.exigeTotalExato ? ' (exato)' : ''}
                          {(comp.valorAdicional || 0) > 0
                            ? ` • ${comp.porcoesGratis} grátis • +R$ ${formatarValor(comp.valorAdicional)}`
                            : ''}
                        </Text>
                      ) : comp.multiplo && (comp.valorAdicional || 0) > 0 ? (
                        <Text style={styles.compGroupMulti}>
                          {usada}/{max} • {comp.porcoesGratis} grátis • +R$ {formatarValor(comp.valorAdicional)}
                        </Text>
                      ) : comp.multiplo ? (
                        <Text style={styles.compGroupMulti}>até {max}</Text>
                      ) : null}
                    </View>
                    {(comp.opcoes || [])
                      .filter((o) => o.disponivel)
                      .map((opcao) => {
                        const qtd = qtdSelecionada(comp.id, opcao.id);
                        const stockQty = opcao.estoque?.quantity ?? null;
                        const esgotado =
                          stockQty != null && stockQty <= 0 && !temIrmaoConvertivel(opcao.estoque);
                        const bloqueada = opcaoBloqueada(comp, opcao);
                        const consumo = Math.max(1, opcao.consomeQtd || 1);
                        const semQuota = usada + consumo > max;

                        if (comp.permiteQuantidade && !opcao.exclusivo) {
                          return (
                            <View key={opcao.id} style={styles.compQtdRow}>
                              <View style={{ flex: 1 }}>
                                <Text
                                  style={[
                                    styles.compQtdNome,
                                    (esgotado || bloqueada) && styles.compQtdNomeInativo,
                                  ]}
                                >
                                  {rotuloOpcao(opcao)}
                                  {opcao.base ? ' • incluso' : ''}
                                  {opcao.valorExtra > 0
                                    ? ` (+R$ ${formatarValor(opcao.valorExtra)})`
                                    : ''}
                                  {esgotado ? ' • esgotado' : ''}
                                </Text>
                                {stockQty != null && stockQty > 0 && stockQty <= 3 && (
                                  <Text style={styles.compQtdEstoque}>⚠ {stockQty} restantes</Text>
                                )}
                              </View>
                              <IconButton
                                icon="minus"
                                size={18}
                                mode="contained-tonal"
                                disabled={qtd <= 0 || opcao.base}
                                onPress={() => alterarQtdOpcao(comp, opcao, -1)}
                              />
                              <Text style={styles.compQtdValor}>{qtd}</Text>
                              <IconButton
                                icon="plus"
                                size={18}
                                mode="contained-tonal"
                                disabled={esgotado || bloqueada || semQuota}
                                onPress={() => alterarQtdOpcao(comp, opcao, 1)}
                              />
                            </View>
                          );
                        }

                        return (
                          <Chip
                            key={opcao.id}
                            selected={qtd > 0}
                            disabled={esgotado || bloqueada || opcao.base}
                            onPress={() =>
                              !esgotado && !bloqueada && toggleCompOpcao(comp, opcao)
                            }
                            style={styles.compOpcaoChip}
                            showSelectedCheck
                          >
                            {rotuloOpcao(opcao)}
                            {opcao.base ? ' • incluso' : ''}
                            {opcao.exclusivo ? ` (ocupa ${consumo})` : ''}
                            {opcao.valorExtra > 0
                              ? ` (+R$ ${formatarValor(opcao.valorExtra)})`
                              : ''}
                            {esgotado ? ' ✕' : ''}
                          </Chip>
                        );
                      })}
                  </View>
                  );
                });
              })()}

              <Divider style={styles.divider} />
              <View style={styles.resumoLinha}>
                <Text style={styles.totalModalLabel}>Total:</Text>
                <Text style={styles.totalModalValor}>
                  R${' '}
                  {formatarValor(
                    (compModalProduct.value || 0) +
                      (compModalProduct.composicoes || []).reduce(
                        (sum, comp) => sum + extraDoGrupo(comp),
                        0
                      )
                  )}
                </Text>
              </View>

              <View style={styles.modalBotoes}>
                <Button
                  mode="contained"
                  onPress={confirmComposicao}
                  style={styles.confirmarButton}
                  icon="cart-plus"
                >
                  {compDestino === 'comanda' ? 'Adicionar à Comanda' : 'Adicionar ao Carrinho'}
                </Button>
                <Button
                  mode="outlined"
                  onPress={() => setCompModalProduct(null)}
                  textColor="#fff"
                >
                  Cancelar
                </Button>
              </View>
            </ScrollView>
          )}
        </Modal>

        {/* Modal Comprovantes do Prêmio */}
        <Modal
          visible={!!comprovantes}
          onDismiss={() => setComprovantes(null)}
          contentContainerStyle={styles.modalContent}
        >
          <ScrollView>
            <Text style={styles.modalTitle}>
              Comprovantes — R$ {formatarValor(comprovantes?.premio?.valor || 0)}
            </Text>
            {comprovantes?.loading ? (
              <ActivityIndicator color="#2196F3" style={{ marginVertical: 24 }} />
            ) : (
              <>
                <Text style={styles.secaoLabel}>Ganho no caça-níquel</Text>
                {comprovantes?.imagem1 ? (
                  <Image source={{ uri: comprovantes.imagem1 }} style={styles.premioPreview} resizeMode="contain" />
                ) : (
                  <Text style={styles.subModuloVazio}>Sem imagem.</Text>
                )}
                <Text style={styles.secaoLabel}>Baixa do valor no jogo</Text>
                {comprovantes?.imagem2 ? (
                  <Image source={{ uri: comprovantes.imagem2 }} style={styles.premioPreview} resizeMode="contain" />
                ) : (
                  <Text style={styles.subModuloVazio}>Sem imagem.</Text>
                )}
              </>
            )}
            <Button mode="outlined" onPress={() => setComprovantes(null)} style={{ marginTop: 8 }}>
              Fechar
            </Button>
          </ScrollView>
        </Modal>

        {/* Modal Pix */}
        <Modal
          visible={pixVisible}
          onDismiss={confirmarSaidaPix}
          contentContainerStyle={styles.modalContent}
        >
          <Text style={styles.modalTitle}>Pagamento Pix</Text>
          {pixData?.qrCodeBase64 ? (
            <Image
              source={{ uri: `data:image/png;base64,${pixData.qrCodeBase64}` }}
              style={styles.qrImage}
              resizeMode="contain"
            />
          ) : (
            <ActivityIndicator size="large" color="#2196F3" style={{ margin: 20 }} />
          )}
          {pixData?.qrCode && (
            <View style={styles.copiaCola}>
              <Text style={styles.copiaColaLabel}>Copia e cola:</Text>
              <Text style={styles.copiaColaTexto} selectable>
                {pixData.qrCode}
              </Text>
            </View>
          )}
          <View style={styles.pixStatusRow}>
            <ActivityIndicator size="small" color="#ffeb3b" />
            <Text style={styles.pixStatusTexto}>
              Aguardando pagamento... ({pixStatus})
            </Text>
          </View>
          {pixPodeVerificar && (
            <Button
              mode="contained"
              icon="refresh"
              onPress={verificarPixManual}
              loading={verificandoPix}
              disabled={verificandoPix}
              style={{ marginTop: 12 }}
            >
              Verificar pagamento agora
            </Button>
          )}
          <Button mode="outlined" onPress={confirmarSaidaPix} textColor="#fff" style={{ marginTop: 12 }}>
            Sair da venda
          </Button>
        </Modal>

        {/* Modal Maquininha (Point) */}
        <Modal
          visible={pointVisible}
          onDismiss={cancelarPoint}
          contentContainerStyle={styles.modalContent}
        >
          <Text style={styles.modalTitle}>Pagamento na Máquina</Text>
          <ActivityIndicator size="large" color="#2196F3" style={{ margin: 20 }} />
          <Text style={styles.pointInfo}>
            {pointOrder?.paymentType === 'credit_card'
              ? 'Crédito'
              : pointOrder?.paymentType === 'debit_card'
              ? 'Débito'
              : 'Aguardando seleção no terminal'}
          </Text>
          <Text style={styles.pointValor}>
            R$ {formatarValor(pointOrder?.amount || calcularTotalFinal())}
          </Text>
          <View style={styles.pixStatusRow}>
            <ActivityIndicator size="small" color="#ffeb3b" />
            <Text style={styles.pixStatusTexto}>
              Aguardando pagamento... ({pointStatus})
            </Text>
          </View>
          <Button mode="outlined" onPress={cancelarPoint} textColor="#fff" style={{ marginTop: 12 }}>
            Cancelar
          </Button>
        </Modal>

        {/* Modal Abrir Caixa */}
        <Modal
          visible={abrirCaixaVisible}
          onDismiss={() => setAbrirCaixaVisible(false)}
          contentContainerStyle={styles.modalContent}
        >
          <ScrollView>
          <Text style={styles.modalTitle}>Abrir Novo Caixa</Text>
          <Text style={styles.caixaFechadoInfo}>Horário de funcionamento: 17h às 06h</Text>
          <TextInput
            label="Saldo Inicial — CAIXA (R$)"
            mode="outlined"
            dense
            keyboardType="numeric"
            value={caixaSaldoInicial}
            onChangeText={setCaixaSaldoInicial}
            style={styles.saqueInput}
          />
          <View style={styles.tipoRow}>
            <TextInput
              label="Saldo BAG (R$)"
              mode="outlined"
              dense
              keyboardType="numeric"
              value={caixaOrigemBAG}
              onChangeText={setCaixaOrigemBAG}
              style={styles.flexInput}
            />
            <TextInput
              label="Saldo MÁQUINA (R$)"
              mode="outlined"
              dense
              keyboardType="numeric"
              value={caixaOrigemMAQUINA}
              onChangeText={setCaixaOrigemMAQUINA}
              style={styles.flexInput}
            />
          </View>
          <TextInput
            label="Observação (opcional)"
            mode="outlined"
            dense
            value={caixaObsAbrir}
            onChangeText={setCaixaObsAbrir}
            style={styles.saqueInput}
          />
          <View style={styles.modalActions}>
            <Button mode="outlined" onPress={() => setAbrirCaixaVisible(false)} textColor="#fff">
              Cancelar
            </Button>
            <Button
              mode="contained"
              icon="door-open"
              onPress={abrirCaixa}
              loading={savingCaixa}
              disabled={savingCaixa}
            >
              Abrir Caixa
            </Button>
          </View>
          </ScrollView>
        </Modal>

        {/* Modal Fechar Caixa */}
        <Modal
          visible={fecharCaixaVisible}
          onDismiss={() => setFecharCaixaVisible(false)}
          contentContainerStyle={styles.modalContent}
        >
          <ScrollView>
          <Text style={styles.modalTitle}>Fechar Caixa</Text>
          <Text style={styles.caixaFechadoInfo}>
            Saldo atual: R$ {formatarValor(caixaAtual?.saldoAtual || 0)}
          </Text>
          <Text style={styles.gastosBarNota}>
            Ao fechar, todas as origens são zeradas:
          </Text>
          <View style={styles.saldosRow}>
            {['BAG', 'MÁQUINA', 'CAIXA'].map((nome) => {
              const og = origemSaldos.find((o) => o.nome === nome);
              return (
                <View key={nome} style={styles.saldoChip}>
                  <Text style={styles.saldoNome}>{nome}</Text>
                  <Text style={styles.saldoValor}>R$ {formatarValor(og?.saldo ?? og?.valor ?? 0)}</Text>
                </View>
              );
            })}
          </View>
          <TextInput
            label="Observação de fechamento (opcional)"
            mode="outlined"
            dense
            value={caixaObsFechar}
            onChangeText={setCaixaObsFechar}
            style={styles.saqueInput}
          />
          <View style={styles.modalActions}>
            <Button mode="outlined" onPress={() => setFecharCaixaVisible(false)} textColor="#fff">
              Cancelar
            </Button>
            <Button
              mode="contained"
              icon="door-closed"
              buttonColor="#e53935"
              onPress={fecharCaixa}
              loading={savingCaixa}
              disabled={savingCaixa}
            >
              Fechar Caixa
            </Button>
          </View>
          </ScrollView>
        </Modal>
      </Portal>
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  content: {
    flex: 1,
    flexDirection: 'column',
    padding: 8,
  },
  leftPanel: {
    flex: 3,
    minHeight: 0,
    marginBottom: 8,
  },
  leftPanelComCarrinho: {
    flex: 1,
  },
  rightPanel: {
    flex: 2,
    minHeight: 0,
  },
  rightPanelComCarrinho: {
    flex: 1.6,
  },
  header: {
    backgroundColor: '#1a1a1a',
  },
  headerTitle: {
    color: '#fff',
  },
  searchInput: {
    marginBottom: 8,
    backgroundColor: '#1a1a1a',
  },
  produtosList: {
    flex: 1,
  },
  produtoCard: {
    marginBottom: 6,
    backgroundColor: '#1a1a1a',
  },
  produtoCardContent: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  produtoInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  produtoTexto: {
    flex: 1,
  },
  produtoNome: {
    fontSize: 14,
    fontWeight: '500',
    color: '#fff',
  },
  badgeConversao: {
    alignSelf: 'flex-start',
    backgroundColor: '#0d6efd',
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
    marginTop: 2,
  },
  produtoUnidade: {
    fontSize: 11,
    color: '#999',
  },
  produtoPreco: {
    fontSize: 13,
    color: '#2196F3',
    fontWeight: 'bold',
  },
  unitOptionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
    gap: 6,
  },
  unitOptionChip: {
    backgroundColor: '#2a2a2a',
  },
  unitOptionChipActive: {
    backgroundColor: '#1565C0',
  },
  unitOptionChipOut: {
    opacity: 0.5,
  },
  unitOptionChipText: {
    color: '#fff',
    fontSize: 12,
  },
  carrinhoCard: {
    flex: 1,
    minHeight: 0,
    marginBottom: 8,
    backgroundColor: '#1a1a1a',
  },
  carrinhoCardInner: {
    flex: 2,
    minHeight: 0,
  },
  carrinhoCardContent: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  carrinhoVazio: {
    textAlign: 'center',
    padding: 20,
    color: '#999',
  },
  carrinhoLista: {
    flex: 1,
  },
  carrinhoItem: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  carrinhoItemInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  carrinhoItemNome: {
    fontSize: 13,
    color: '#fff',
    flex: 1,
  },
  carrinhoItemComp: {
    fontSize: 11,
    color: '#90caf9',
    fontStyle: 'italic',
    marginTop: 2,
  },
  carrinhoItemPreco: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#fff',
  },
  carrinhoItemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantidade: {
    fontSize: 16,
    fontWeight: 'bold',
    marginHorizontal: 8,
    color: '#fff',
  },
  totalCard: {
    marginBottom: 8,
    backgroundColor: '#1a1a1a',
  },
  totalCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  totalLabel: {
    fontSize: 14,
    color: '#fff',
  },
  totalValor: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#4caf50',
  },
  finalizarButton: {
    paddingVertical: 4,
    backgroundColor: '#4caf50',
  },
  modalContent: {
    backgroundColor: '#1a1a1a',
    padding: 20,
    margin: 16,
    borderRadius: 8,
    maxHeight: '90%',
  },
  modalKeyboardWrap: {
    flexShrink: 1,
  },
  // Espaço extra para o campo de saque poder subir ao topo ao receber foco
  checkoutScrollContent: {
    paddingBottom: 320,
  },
  modalTitle: {
    color: '#2196F3',
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 12,
    textAlign: 'center',
  },
  resumoLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 2,
  },
  resumoTexto: {
    color: '#ccc',
    fontSize: 14,
  },
  totalModalLabel: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  totalModalValor: {
    color: '#4caf50',
    fontSize: 18,
    fontWeight: 'bold',
  },
  secaoLabel: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    marginTop: 12,
    marginBottom: 6,
  },
  caixaSubTabBar: {
    flexGrow: 0,
    flexShrink: 0,
    paddingVertical: 6,
    marginBottom: 8,
  },
  caixaContent: {
    flex: 1,
  },
  caixaCard: {
    backgroundColor: '#1a1a1a',
    marginBottom: 10,
  },
  caixaStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  caixaBadgeAberto: {
    backgroundColor: '#2e7d32',
  },
  caixaBadgeFechado: {
    backgroundColor: '#555',
  },
  caixaStatusTime: {
    color: '#bbb',
    fontSize: 12,
    flexShrink: 1,
  },
  caixaResumoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  caixaResumoItem: {
    width: '50%',
    paddingVertical: 6,
  },
  caixaResumoLabel: {
    color: '#999',
    fontSize: 12,
  },
  caixaResumoValor: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  caixaBtnFechar: {
    backgroundColor: '#e53935',
    marginTop: 10,
  },
  caixaBtnAbrir: {
    backgroundColor: '#4caf50',
    marginTop: 12,
  },
  caixaTransacaoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#151515',
    borderRadius: 8,
    padding: 10,
    marginBottom: 6,
  },
  caixaTransacaoCat: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 13,
  },
  caixaTransacaoDesc: {
    color: '#ccc',
    fontSize: 12,
  },
  caixaTransacaoTime: {
    color: '#888',
    fontSize: 11,
    marginTop: 2,
  },
  caixaTransacaoValor: {
    fontWeight: 'bold',
    fontSize: 14,
    marginLeft: 8,
  },
  caixaFechadoTitulo: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 4,
  },
  caixaFechadoInfo: {
    color: '#999',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  caixaHistResumo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginVertical: 4,
  },
  caixaHistItem: {
    color: '#ddd',
    fontSize: 12,
  },
  gastosBarNota: {
    color: '#888',
    fontSize: 11,
    marginBottom: 8,
  },
  gastosBarSemanaTitulo: {
    color: '#fff',
    fontWeight: 'bold',
    marginBottom: 6,
  },
  gastosBarTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  gastosBarTag: {
    color: '#ddd',
    fontSize: 12,
  },
  gastosBarFuncNome: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  descontoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chip: {
    marginRight: 6,
  },
  descontoInput: {
    flex: 1,
    marginLeft: 6,
    backgroundColor: '#333',
  },
  divider: {
    backgroundColor: '#444',
    marginVertical: 10,
  },
  formasContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  formaChip: {
    marginRight: 8,
    marginBottom: 8,
  },
  campoEspecifico: {
    marginTop: 12,
  },
  trocoTexto: {
    color: '#4caf50',
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 8,
  },
  avisoVale: {
    color: '#ffeb3b',
    fontSize: 12,
    marginTop: 8,
  },
  clientesLista: {
    maxHeight: 200,
  },
  novoClienteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  novoClienteInput: {
    flex: 1,
    marginRight: 8,
  },
  saqueVendaBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(33,150,243,0.12)',
  },
  saqueVendaDivider: {
    marginVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  compGroup: {
    marginBottom: 12,
  },
  compGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  compGroupNome: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#fff',
  },
  compGroupMulti: {
    fontSize: 12,
    color: '#90caf9',
  },
  compOpcaoChip: {
    marginBottom: 6,
  },
  compQtdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  compQtdNome: {
    color: '#fff',
    fontSize: 14,
  },
  compQtdNomeInativo: {
    color: '#777',
  },
  compQtdEstoque: {
    color: '#ffb74d',
    fontSize: 11,
  },
  compQtdValor: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
    minWidth: 24,
    textAlign: 'center',
  },
  modalBotoes: {
    marginTop: 16,
  },
  confirmarButton: {
    backgroundColor: '#4caf50',
    marginBottom: 8,
  },
  qrImage: {
    width: 220,
    height: 220,
    alignSelf: 'center',
    backgroundColor: '#fff',
    borderRadius: 8,
  },
  copiaCola: {
    marginTop: 12,
    backgroundColor: '#333',
    padding: 8,
    borderRadius: 4,
  },
  copiaColaLabel: {
    color: '#999',
    fontSize: 12,
  },
  copiaColaTexto: {
    color: '#fff',
    fontSize: 11,
  },
  pixStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  pixStatusTexto: {
    color: '#ffeb3b',
    marginLeft: 8,
  },
  subTabBar: {
    flexGrow: 0,
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#1a1a1a',
  },
  subTabChip: {
    marginRight: 6,
    marginBottom: 4,
  },
  subModuloContainer: {
    flex: 1,
    padding: 12,
  },
  subModuloHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subModuloTitulo: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  subModuloVazio: {
    color: '#999',
    fontStyle: 'italic',
    marginTop: 16,
    textAlign: 'center',
  },
  loadingBox: {
    alignItems: 'center',
    paddingTop: 40,
  },
  loadingTexto: {
    color: '#999',
    marginTop: 12,
    fontSize: 15,
  },
  comandaCard: {
    marginBottom: 10,
    backgroundColor: '#1a1a1a',
  },
  comandaCliente: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  comandaClienteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  comandaClienteTotal: {
    color: '#4caf50',
    fontSize: 13,
    fontWeight: 'bold',
  },
  comandaSubCard: {
    backgroundColor: '#111',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  comandaSubTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  comandaSubId: {
    color: '#2196F3',
    fontWeight: 'bold',
    fontSize: 13,
  },
  comandaSubValor: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  comandaInfo: {
    color: '#bbb',
    marginTop: 2,
    marginBottom: 8,
  },
  comandaPagarBtn: {
    backgroundColor: '#4CAF50',
  },
  comandaAcoes: {
    flexDirection: 'row',
    gap: 8,
  },
  comandaAcaoBtn: {
    flex: 1,
  },
  comandaAddProdutoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  comandaAddLista: {
    maxHeight: 220,
    marginBottom: 8,
  },
  comandaBanner: {
    color: '#4CAF50',
    marginBottom: 8,
    fontWeight: 'bold',
  },
  saqueCard: {
    backgroundColor: '#1a1a1a',
  },
  saqueInput: {
    marginBottom: 10,
    backgroundColor: '#1a1a1a',
  },
  saqueInfo: {
    color: '#bbb',
    marginBottom: 6,
  },
  saqueButton: {
    marginTop: 12,
    backgroundColor: '#FF9800',
  },
  pointInfo: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 16,
  },
  pointValor: {
    color: '#4CAF50',
    textAlign: 'center',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 4,
  },
  subTabBarContent: {
    alignItems: 'center',
    paddingRight: 8,
  },
  origemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  origemPickerWrap: {
    flex: 1,
    backgroundColor: '#2a2a2a',
    borderRadius: 4,
    marginRight: 6,
    marginBottom: 6,
    justifyContent: 'center',
  },
  origemPicker: {
    color: '#fff',
  },
  origemValorInput: {
    width: 100,
    backgroundColor: '#1a1a1a',
  },
  saldosRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 10,
  },
  saldoChip: {
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#333',
  },
  saldoNome: {
    color: '#999',
    fontSize: 11,
  },
  saldoValor: {
    color: '#4caf50',
    fontSize: 15,
    fontWeight: 'bold',
  },
  somaOk: {
    color: '#4caf50',
  },
  somaErro: {
    color: '#ff9800',
  },
  stepIndicator: {
    color: '#2196F3',
    fontWeight: 'bold',
    marginBottom: 8,
  },
  premioPreview: {
    width: '100%',
    height: 180,
    borderRadius: 8,
    marginVertical: 8,
    backgroundColor: '#000',
  },
  premioBotoes: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  premioConfirmImgs: {
    flexDirection: 'row',
    marginVertical: 8,
  },
  premioThumb: {
    width: 90,
    height: 90,
    borderRadius: 6,
    marginRight: 8,
    backgroundColor: '#000',
  },
  configSubtabs: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  dataFiltroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dataInput: {
    flex: 1,
    marginRight: 6,
    backgroundColor: '#1a1a1a',
  },
  pedidoItem: {
    color: '#bbb',
    fontSize: 13,
    marginTop: 2,
  },
  pedidoItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginTop: 2,
    gap: 8,
  },
  pedidoItemNome: {
    color: '#bbb',
    fontSize: 13,
    flex: 1,
  },
  pedidoItemValor: {
    color: '#ddd',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
  },
  pedidoAcoes: {
    flexDirection: 'row',
    marginTop: 8,
    gap: 8,
  },
  tipoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
    flexWrap: 'wrap',
    gap: 6,
  },
  flexInput: {
    flex: 1,
    backgroundColor: '#1a1a1a',
  },
  smallInput: {
    width: 90,
    marginLeft: 6,
    backgroundColor: '#1a1a1a',
  },
  configItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#333',
    paddingVertical: 2,
  },
  configItemNome: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '500',
  },
  formaConfigBlock: {
    marginBottom: 4,
  },
  formaPointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  formaPointLabel: {
    color: '#ccc',
    fontSize: 13,
  },
  formaPointPickerWrap: {
    backgroundColor: '#2a2a2a',
    borderRadius: 6,
    marginTop: 4,
    marginLeft: 8,
  },
  formaPointPicker: {
    color: '#fff',
  },
  formaConfigDivider: {
    backgroundColor: '#333',
    marginTop: 6,
  },
  pointConfigTitulo: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
    marginTop: 4,
    marginBottom: 4,
  },
  pointTerminalAtual: {
    color: '#ccc',
    fontSize: 13,
    marginTop: 8,
    marginBottom: 4,
  },
  pointTerminalAtualId: {
    color: '#fff',
    fontWeight: 'bold',
  },
  pointTerminalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  pointTerminalRowSel: {
    backgroundColor: 'rgba(76,175,80,0.12)',
    borderRadius: 6,
    paddingHorizontal: 6,
  },
  pointTerminalId: {
    color: '#fff',
    fontSize: 13,
    fontWeight: 'bold',
  },
  pointTerminalModo: {
    color: '#999',
    fontSize: 12,
    marginTop: 2,
  },
  pointTerminalAcoes: {
    alignItems: 'flex-end',
    gap: 4,
  },
  pointParcelasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  pointParcelasInput: {
    width: 70,
    marginLeft: 8,
  },
  configItemSub: {
    color: '#999',
    fontSize: 12,
  },
  limiteRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
