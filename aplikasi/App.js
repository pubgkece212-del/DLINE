import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import CookieManager from "@preeternal/react-native-cookie-manager";

import config from "./config.json";

Notifications.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false})});

const WEB_SCHEME = /^(https?|about|blob|data):/i;

export default function App() {
  const web = useRef(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sendToWeb = useCallback((name,detail) => {
    const script = `window.dispatchEvent(new CustomEvent(${JSON.stringify(name)},{detail:${JSON.stringify(detail)}}));true;`;
    web.current?.injectJavaScript(script);
  }, []);
  useEffect(() => {
    Notifications.setNotificationChannelAsync('dline-alerts-v2',{name:'Pesanan dan chat DLINE',importance:Notifications.AndroidImportance.HIGH,sound:'dline_alert.wav',vibrationPattern:[0,250,150,250],lightColor:'#D4A629'}).catch(()=>{});
    const response=Notifications.addNotificationResponseReceivedListener(()=>{web.current?.injectJavaScript("location.href='/pesan';true;");});
    return ()=>response.remove();
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (Platform.OS === 'android' && state !== 'active') CookieManager.flush().catch(() => {});
    });
    return () => sub.remove();
  }, []);
  const handleMessage = useCallback(async (event) => {
    try {
      const url=new URL(event.nativeEvent.url);
      if(url.origin!==new URL(config.url).origin)return;
      const message=JSON.parse(event.nativeEvent.data);
      if(message.type==='dline-session-changed'){
        if(Platform.OS==='android') await CookieManager.flush();
        return;
      }
      if(message.type==='dline-request-location'){
        try {
          if(Platform.OS!=='android'){sendToWeb('dline-location-permission',true);return;}
          const result=await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
          sendToWeb('dline-location-permission',result[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]===PermissionsAndroid.RESULTS.GRANTED||result[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]===PermissionsAndroid.RESULTS.GRANTED);
        } catch {sendToWeb('dline-location-permission',false);}
        return;
      }
      if(message.type!=='dline-enable-notifications')return;
      const permission=await Notifications.requestPermissionsAsync();
      if(permission.status!=='granted'){sendToWeb('dline-push-error','Izin notifikasi belum diberikan.');return;}
      const result=await Notifications.getDevicePushTokenAsync();
      if(result.type!=='android'||typeof result.data!=='string')throw new Error('Token perangkat tidak tersedia');
      sendToWeb('dline-push-token',result.data);
    } catch(err){sendToWeb('dline-push-error','Notifikasi belum dapat diaktifkan. Periksa izin dan koneksi.');}
  }, [sendToWeb]);

  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack && web.current) {
        web.current.goBack();
        return true;
      }
      return false;
    });
    return () => listener.remove();
  }, [canGoBack]);

  const openRequest = useCallback((request) => {
    if (WEB_SCHEME.test(request.url)) {
      return true;
    }
    Linking.openURL(request.url).catch(() => {});
    return false;
  }, []);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.page} edges={["top", "left", "right"]}>
        <StatusBar style={config.statusBar} />
        {failed ? (
          <View style={styles.center}>
            <Text style={styles.title}>Tidak bisa terhubung</Text>
            <Text style={styles.text}>Cek koneksi internet kamu, lalu coba lagi.</Text>
            <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
              <Text style={styles.buttonText}>Coba lagi</Text>
            </Pressable>
          </View>
        ) : (
          <WebView
            key={attempt}
            ref={web}
            source={{ uri: config.url }}
            style={styles.web}
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={openRequest}
            onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
            onMessage={handleMessage}
            injectedJavaScriptBeforeContentLoaded={"window.dlineNativeLocationPermission=true;true;"}
            onError={() => setFailed(true)}
            onContentProcessDidTerminate={() => web.current && web.current.reload()}
            onRenderProcessGone={retry}
            onFileDownload={({ nativeEvent }) => Linking.openURL(nativeEvent.downloadUrl).catch(() => {})}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.loading}>
                <ActivityIndicator size="large" color="#2563eb" />
              </View>
            )}
            geolocationEnabled
            mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            allowsBackForwardNavigationGestures
            pullToRefreshEnabled
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
          />
        )}
        <SafeAreaView edges={["bottom"]} style={styles.bottom} />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: config.color },
  web: { flex: 1, backgroundColor: "#ffffff" },
  bottom: { backgroundColor: "#ffffff" },
  loading: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: "#ffffff" },
  title: { fontSize: 20, fontWeight: "700", color: "#0f172a", textAlign: "center" },
  text: { marginTop: 8, fontSize: 15, color: "#475569", textAlign: "center" },
  button: { marginTop: 24, borderRadius: 999, backgroundColor: "#2563eb", paddingHorizontal: 28, paddingVertical: 14 },
  buttonText: { fontSize: 15, fontWeight: "600", color: "#ffffff" },
});
