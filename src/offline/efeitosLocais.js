import { chavesDaRota, modificarCache } from './armazenamento';

const unidade = (u) => String(u ?? '').trim().toUpperCase();

async function alterarLista(caminho, fn) {
  const chaves = await chavesDaRota(caminho);
  for (const chave of chaves) {
    await modificarCache(chave, (lista) => (Array.isArray(lista) ? fn(lista) : undefined));
  }
}

// Venda offline: baixa a quantidade vendida no estoque guardado para o PDV não vender além do saldo local.
async function baixarEstoqueDaVenda(dados) {
  const itens = Array.isArray(dados?.items) ? dados.items : [];
  await alterarLista('/api/estoque_prod', (lista) =>
    lista.map((e) => {
      const vendido = itens.find((i) => i.id === e.id);
      return vendido
        ? { ...e, quantity: Math.max(0, (Number(e.quantity) || 0) - (Number(vendido.quantity) || 0)) }
        : e;
    })
  );
}

async function somarEntrada(dados) {
  await alterarLista('/api/estoque_prod', (lista) =>
    lista.map((e) =>
      e.productId === dados?.productId && unidade(e.unit) === unidade(dados?.unit)
        ? { ...e, quantity: (Number(e.quantity) || 0) + (Number(dados?.quantity) || 0) }
        : e
    )
  );
}

// Reflete localmente uma gravação enfileirada para as telas offline continuarem coerentes.
export async function aplicarEfeitoLocal(metodo, caminho, dados, tempId) {
  try {
    if (metodo === 'post' && caminho === '/api/sales') return await baixarEstoqueDaVenda(dados);
    if (metodo === 'post' && caminho === '/api/estoque_prod/entrada') return await somarEntrada(dados);

    const m = caminho.match(/^\/api\/([a-z0-9_-]+)(?:\/(-?\d+))?$/i);
    if (!m || m[1] === 'sales') return undefined;
    const [, colecao, id] = m;

    await alterarLista(`/api/${colecao}`, (lista) => {
      if (metodo === 'post' && !id) return [...lista, { ...dados, id: tempId, offline: true }];
      if (metodo === 'put' && id) return lista.map((it) => (String(it?.id) === id ? { ...it, ...dados } : it));
      if (metodo === 'delete' && id) return lista.filter((it) => String(it?.id) !== id);
      return undefined;
    });
  } catch (erro) {
    console.warn('Falha ao aplicar efeito local offline:', erro.message);
  }
  return undefined;
}
