import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { WebView } from 'react-native-webview';

const ORIGIN = 'https://dline.kiospanel.my.id';
const KEY = 'dline_staff_session';

async function api(path, data) {
  const response = await fetch(ORIGIN + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) { const err = new Error(result.error || 'Tidak dapat terhubung.'); err.status = response.status; throw err; }
  return result;
}

export default function App() {
  const web = useRef(null);
  const [state, setState] = useState('loading');
  const [token, setToken] = useState(null);
  const [role, setRole] = useState('driver');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);

  const restore = useCallback(async () => {
    setState('loading'); setError('');
    try {
      const saved = await SecureStore.getItemAsync(KEY);
      if (!saved) { setState('login'); return; }
      try { await api('/api/staff/app-session', { token: saved }); }
      catch (e) {
        if (e.status === 401) { await SecureStore.deleteItemAsync(KEY); setState('login'); setError('Sesi berakhir. Silakan masuk kembali.'); return; }
        throw e;
      }
      setToken(saved); setState('web');
    } catch { setState('offline'); setError('Tidak dapat terhubung. Periksa internet lalu coba lagi.'); }
  }, []);
  useEffect(() => { restore(); }, [restore]);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (state === 'web' && canGoBack && web.current) { web.current.goBack(); return true; } return false; }); return () => sub.remove(); }, [state, canGoBack]);

  const login = async () => {
    if (!username.trim() || !password) { setError('Isi nama pengguna dan kata sandi.'); return; }
    setBusy(true); setError('');
    try {
      const result = await api('/api/staff/app-login', { role, username: username.trim(), password });
      if (!/^[a-f0-9]{64}$/.test(result.token || '')) throw new Error('Sesi tidak tersedia.');
      await SecureStore.setItemAsync(KEY, result.token);
      setPassword(''); setToken(result.token); setState('web');
    } catch (e) { setError(e.message || 'Tidak dapat masuk.'); }
    finally { setBusy(false); }
  };
  const message = async event => {
    try {
      if (new URL(event.nativeEvent.url).origin !== ORIGIN) return;
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'dline-staff-logout') { await SecureStore.deleteItemAsync(KEY); setToken(null); setState('login'); return; }
      if (data.type === 'dline-request-location') {
        let allowed = Platform.OS !== 'android';
        if (Platform.OS === 'android') { const result = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]); allowed = result[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED || result[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED; }
        web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('dline-location-permission',{detail:${JSON.stringify(allowed)}}));true;`);
      }
    } catch { web.current?.injectJavaScript("window.dispatchEvent(new CustomEvent('dline-location-permission',{detail:false}));true;"); }
  };
  const openRequest = request => {
    if (request.url.startsWith(ORIGIN + '/') || request.url === ORIGIN || /^(about|blob|data):/i.test(request.url)) return true;
    Linking.openURL(request.url).catch(() => {}); return false;
  };
  return <SafeAreaProvider><SafeAreaView style={styles.page} edges={['top','left','right','bottom']}><StatusBar style="dark" />
    {state === 'web' && token ? <WebView ref={web} source={{ uri: ORIGIN + '/api/staff/app-restore', method: 'POST', body: JSON.stringify({ token }), headers: { 'Content-Type': 'application/json' } }} onMessage={message} onShouldStartLoadWithRequest={openRequest} onNavigationStateChange={s => setCanGoBack(s.canGoBack)} injectedJavaScriptBeforeContentLoaded="window.dlineNativeLocationPermission=true;window.dlineStaffApp=true;true;" geolocationEnabled sharedCookiesEnabled mediaCapturePermissionGrantType="grantIfSameHostElsePrompt" setSupportMultipleWindows={false} startInLoadingState renderLoading={() => <ActivityIndicator style={styles.loading} size="large" color="#c39a20" />} onError={() => { setState('offline'); setError('Tidak dapat terhubung. Periksa internet lalu coba lagi.'); }} /> :
    <View style={styles.center}>
      {state === 'loading' ? <ActivityIndicator size="large" color="#c39a20" /> : <>
        <Text style={styles.brand}>DLINE <Text style={styles.gold}>Staf</Text></Text>
        {state === 'offline' ? <><Text style={styles.error}>{error}</Text><Pressable style={styles.button} onPress={restore}><Text style={styles.buttonText}>Coba lagi</Text></Pressable></> : <>
          <Text style={styles.subtitle}>Masuk sebagai admin atau driver</Text>
          <View style={styles.roles}>{['driver','admin'].map(r => <Pressable key={r} style={[styles.role, role === r && styles.selected]} onPress={() => setRole(r)}><Text style={styles.roleText}>{r === 'driver' ? 'Driver' : 'Admin'}</Text></Pressable>)}</View>
          <TextInput style={styles.input} placeholder="Nama pengguna" autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} />
          <TextInput style={styles.input} placeholder="Kata sandi" secureTextEntry value={password} onChangeText={setPassword} />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Pressable style={styles.button} onPress={login} disabled={busy}><Text style={styles.buttonText}>{busy ? 'Memproses…' : 'Masuk'}</Text></Pressable>
          <Text style={styles.note}>Sesi disimpan di perangkat ini. Jangan bagikan akun kepada orang lain.</Text>
        </>}
      </>}
    </View>}
  </SafeAreaView></SafeAreaProvider>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' }, center: { flex: 1, justifyContent: 'center', padding: 26 }, loading: { flex: 1 },
  brand: { fontSize: 32, fontWeight: '900', color: '#171717' }, gold: { color: '#ac8210' }, subtitle: { fontSize: 16, color: '#555', marginTop: 8, marginBottom: 24 },
  roles: { flexDirection: 'row', gap: 10, marginBottom: 18 }, role: { flex: 1, borderWidth: 1, borderColor: '#d6d6d6', padding: 14, borderRadius: 10, alignItems: 'center' }, selected: { borderColor: '#a77d10', backgroundColor: '#fff3c9' }, roleText: { fontSize: 16, fontWeight: '700', color: '#222' },
  input: { borderWidth: 1, borderColor: '#cfcfcf', borderRadius: 10, padding: 14, fontSize: 16, marginBottom: 12, color: '#171717' }, button: { backgroundColor: '#171717', padding: 16, borderRadius: 10, alignItems: 'center', marginTop: 6 }, buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 }, error: { color: '#a12720', marginBottom: 12 }, note: { color: '#666', marginTop: 18, lineHeight: 20 }
});
