import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, TextInput as TextInputNativo } from 'react-native';

const ALTURA_TECLADO_PADRAO = 320;
const FOLGA_NO_TOPO = 60;

// ScrollView que, com o teclado aberto, rola o campo em foco para a parte visível (acima do teclado).
// Substitui o ScrollView do react-native sem mudar o uso: aceita as mesmas props e ref.
const ScrollFormulario = forwardRef(function ScrollFormulario(
  { contentContainerStyle, keyboardShouldPersistTaps = 'handled', ...props },
  refExterna
) {
  const ref = useRef(null);
  const campoAnterior = useRef(null);
  const [alturaTeclado, setAlturaTeclado] = useState(0);

  useImperativeHandle(refExterna, () => ref.current);

  const rolarParaCampoFocado = () => {
    const campo = TextInputNativo.State?.currentlyFocusedInput?.();
    const interno = ref.current?.getInnerViewRef?.();
    if (!campo || !interno || !campo.measureLayout) return;
    // Falha silenciosa quando o campo em foco não está dentro deste ScrollView.
    campo.measureLayout(
      interno,
      (_x, y) => ref.current?.scrollTo({ y: Math.max(0, y - FOLGA_NO_TOPO), animated: true }),
      () => {}
    );
  };

  useEffect(() => {
    const mostrar = Keyboard.addListener('keyboardDidShow', (evento) => {
      setAlturaTeclado(evento?.endCoordinates?.height || ALTURA_TECLADO_PADRAO);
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
  }, []);

  // Teclado aberto: acompanha a troca de campo (ex.: tecla "próximo") e rola até o novo campo.
  useEffect(() => {
    if (!alturaTeclado) return undefined;
    const timer = setInterval(() => {
      const atual = TextInputNativo.State?.currentlyFocusedInput?.();
      if (atual && atual !== campoAnterior.current) {
        campoAnterior.current = atual;
        rolarParaCampoFocado();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [alturaTeclado]);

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
      {...props}
    />
  );
});

export default ScrollFormulario;
