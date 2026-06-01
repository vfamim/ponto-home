import React from 'react';
import { StyleSheet, Text, View, Pressable, Linking } from 'react-native';
import { useRouter } from 'expo-router';

export default function MobileWelcome() {
  const router = useRouter();

  const handleAdminChoice = async () => {
    // Abre a URL administrativa da Vercel no navegador padrão do aparelho
    const adminUrl = 'https://ponto-home-vfamims-projects.vercel.app';
    const supported = await Linking.canOpenURL(adminUrl);
    if (supported) {
      await Linking.openURL(adminUrl);
    }
  };

  const handleWorkerChoice = () => {
    router.push('/pin-login');
  };

  return (
    <View style={styles.container}>
      {/* Elemento de design: Círculos de gradiente de fundo simulados */}
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />

      {/* Cabeçalho */}
      <View style={styles.header}>
        <View style={styles.logoContainer}>
          <Text style={styles.logoIcon}>⏰</Text>
        </View>
        <Text style={styles.title}>Ponto Home</Text>
        <Text style={styles.subtitle}>
          Controle de ponto eletrônico residencial inteligente e seguro.
        </Text>
      </View>

      {/* Seletor de Perfil */}
      <View style={styles.selectionArea}>
        <Text style={styles.selectionTitle}>SELECIONE SEU PERFIL DE ACESSO</Text>

        {/* Card do Colaborador */}
        <Pressable style={styles.cardColaborador} onPress={handleWorkerChoice}>
          <View style={styles.cardContent}>
            <View style={styles.iconContainerColaborador}>
              <Text style={styles.iconStyle}>🔑</Text>
            </View>
            <View style={styles.cardTextContainer}>
              <Text style={styles.cardTitle}>Portal do Colaborador</Text>
              <Text style={styles.cardDesc}>
                Registre sua jornada diária rapidamente usando seu PIN de 4 dígitos.
              </Text>
            </View>
          </View>
          <View style={styles.arrowContainer}>
            <Text style={styles.arrowStyle}>➔</Text>
          </View>
        </Pressable>

        {/* Card do Administrador */}
        <Pressable style={styles.cardAdmin} onPress={handleAdminChoice}>
          <View style={styles.cardContent}>
            <View style={styles.iconContainerAdmin}>
              <Text style={styles.iconStyle}>🛡️</Text>
            </View>
            <View style={styles.cardTextContainer}>
              <Text style={styles.cardTitle}>Área do Administrador</Text>
              <Text style={styles.cardDesc}>
                Acesse o painel completo para gerenciar colaboradores e relatórios.
              </Text>
            </View>
          </View>
          <View style={styles.arrowContainer}>
            <Text style={styles.arrowStyle}>➔</Text>
          </View>
        </Pressable>
      </View>

      {/* Rodapé */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Ponto Home • Respeito e transparência em todas as jornadas.
        </Text>
        <Text style={styles.footerSubText}>
          Validação por geolocalização segura.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
    paddingHorizontal: 24,
    justifyContent: 'space-between',
    paddingVertical: 48,
  },
  glowTop: {
    position: 'absolute',
    top: -100,
    left: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  glowBottom: {
    position: 'absolute',
    bottom: -100,
    right: -100,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: 'rgba(20, 184, 166, 0.08)',
  },
  header: {
    alignItems: 'center',
    marginTop: 24,
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: 24,
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#10b981',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 5,
  },
  logoIcon: {
    fontSize: 40,
  },
  title: {
    fontSize: 28,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
    paddingHorizontal: 16,
  },
  selectionArea: {
    marginVertical: 'auto',
    width: '100%',
  },
  selectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    letterSpacing: 1.5,
    textAlign: 'center',
    marginBottom: 16,
  },
  cardColaborador: {
    width: '100%',
    backgroundColor: 'rgba(30, 41, 59, 0.6)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 20,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  cardAdmin: {
    width: '100%',
    backgroundColor: 'rgba(30, 41, 59, 0.6)',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 20,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconContainerColaborador: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  iconContainerAdmin: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(14, 165, 233, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(14, 165, 233, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  iconStyle: {
    fontSize: 24,
  },
  cardTextContainer: {
    flex: 1,
    paddingRight: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  cardDesc: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 4,
    lineHeight: 16,
  },
  arrowContainer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowStyle: {
    color: '#10b981',
    fontSize: 12,
    fontWeight: 'bold',
  },
  footer: {
    alignItems: 'center',
  },
  footerText: {
    fontSize: 11,
    color: '#475569',
    textAlign: 'center',
  },
  footerSubText: {
    fontSize: 10,
    color: '#334155',
    marginTop: 2,
  },
});
