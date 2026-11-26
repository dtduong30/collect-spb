'use client';
import dynamic from 'next/dynamic';

// Dexie (IndexedDB) must never run on the server: the whole shell renders on the client.
const App = dynamic(() => import('@/components/App'), { ssr: false });

export default function Page() {
  return <App />;
}
