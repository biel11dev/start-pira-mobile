import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Dimensions, Keyboard, ScrollView, StyleSheet, TextInput as TextInputNativo } from 'react-native';

const ALTURA_TECLADO_PADRAO = 320;
const MARGEM_SOBRE_TECLADO = 24;

// ScrollView que, com o teclado aberto, rola o conteúdo só o suficiente para o campo em foco
// não ficar escondido atrás do teclado. Campos já visíveis (ex.: no topo) não se movem.
// Substitui o ScrollView do react-native sem mudar o uso: aceita as mesmas props e ref.
const ScrollFormulario = forwardRef(function ScrollFormulario(
  { contentContainerStyle, keyboardShouldPersistTaps = 'handled', onScroll, horizontal, ...props },
  refExterna
) {
  const ref = useRef(null);
  const campoAnterior = useRef(null);
  const offsetAtual = useRef(0);
  const topoTeclado = useRef(Dimensions.get('window').height);
  const [alturaTeclado, setAlturaTeclado] = useState(0);

  useImperativeHandle(refExterna, () => ref.current);

  const rolarSeEscondido = () => {
    const campo = TextInputNativo.State?.currentlyFocusedInput?.();
    if (!campo?.measureInWindow) return;
    campo.measureInWindow((_x, y, _largura, altura) => {
      const excesso = y + altura + MARGEM_SOBRE_TECLADO - topoTeclado.current;
      if (excesso > 0) {
        ref.current?.scrollTo({ y: offsetAtual.current + excesso, animated: true });
      }
    });
  };

  useEffect(() => {
    if (horizontal) return undefined;
    const mostrar = Keyboard.addListener('keyboardDidShow', (evento) => {
      const coords = evento?.endCoordinates;
      topoTeclado.current = coords?.screenY || Dimensions.get('window').height - (coords?.height || ALTURA_TECLADO_PADRAO);
      setAlturaTeclado(coords?.height || ALTURA_TECLADO_PADRAO);
      campoAnterior.current = null;
    });
    const esconder = Keyboard.addListener('keyboardDidHide', () => {
      setAlturaTeclado(0);
      campoAnterior.current = null;
    });
    return () => {
      mostrar.remove();
      esconder.remove();
    };
  }, [horizontal]);

  // Teclado aberto: acompanha a troca de campo (ex.: tecla "próximo") e rola só se o novo campo ficar escondido.
  useEffect(() => {
    if (horizontal || !alturaTeclado) return undefined;
    const timer = setInterval(() => {
      const atual = TextInputNativo.State?.currentlyFocusedInput?.();
      if (atual && atual !== campoAnterior.current) {
        campoAnterior.current = atual;
        rolarSeEscondido();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [alturaTeclado, horizontal]);

  // Barras horizontais (abas) não são formulário: sem espaço extra nem rolagem automática.
  if (horizontal) {
    return (
      <ScrollView
        ref={ref}
        horizontal
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        contentContainerStyle={contentContainerStyle}
        onScroll={onScroll}
        {...props}
      />
    );
  }

  // Espaço extra no fim para o último campo conseguir subir acima do teclado.
  const base = StyleSheet.flatten(contentContainerStyle) || {};
  const estiloConteudo = alturaTeclado
    ? [contentContainerStyle, { paddingBottom: Math.max(base.paddingBottom || 0, alturaTeclado) }]
    : contentContainerStyle;

  return (
    <ScrollView
      ref={ref}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      contentContainerStyle={estiloConteudo}
      scrollEventThrottle={16}
      onScroll={(evento) => {
        offsetAtual.current = evento.nativeEvent.contentOffset.y;
        onScroll?.(evento);
      }}
      {...props}
    />
  );
});

export default ScrollFormulario;
