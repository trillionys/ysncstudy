// Firebase 웹 앱 구성정보(클라이언트 공개값, 비밀키 아님) — cpa-concept-lab 프로젝트.
// 데이터 보호는 Firebase Authentication + Firestore 보안 규칙(cpa-concept-lab-web/firestore.rules)으로 한다.
// 서비스 계정 키·OAuth Client Secret 은 절대 넣지 않는다. Google Analytics 는 쓰지 않는다.
const env = import.meta.env;
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyCFV6XaRb6tmUi2IPWluhAfhtHrFyjkXkc',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'cpa-concept-lab.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'cpa-concept-lab',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'cpa-concept-lab.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '712678058101',
  appId: env.VITE_FIREBASE_APP_ID || '1:712678058101:web:c4311442d05845e97bf03c',
};
/** 개발·테스트 전용: 로컬 에뮬레이터 연결 */
export const useEmulators = env.VITE_FIREBASE_USE_EMULATORS === 'true';
