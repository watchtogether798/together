'use client';
// The compact TOGETHER room shown in the Android app's floating bubble, on top of Netflix etc.
import { useEffect } from 'react';
import { useApp } from '@/components/Providers';
import { HeartLoader } from '@/components/ui';
import { RoomProvider, useRoom } from '@/components/room/RoomProvider';
import { CallProvider } from '@/components/room/CallProvider';
import { FloatContent } from '@/components/room/FloatWindow';

export default function BubblePage() {
  const { me } = useApp();
  if (!me) return <HeartLoader text="" />;
  if (!me.user || !me.couple?.paired) {
    return <main className="grid h-screen place-items-center p-4 text-center text-sm text-haze">Open TOGETHER and join your room first.</main>;
  }
  return (
    <RoomProvider>
      <CallProvider>
        <Bubble />
      </CallProvider>
    </RoomProvider>
  );
}

function Bubble() {
  const { setStarted } = useRoom();
  // The app already allows sound and video, so no "Tap to start" is needed in the bubble.
  useEffect(() => setStarted(true), [setStarted]);
  return <FloatContent pending={null} clearPending={() => {}} onClose={() => window.TogetherAndroid?.closeBubble()} />;
}
