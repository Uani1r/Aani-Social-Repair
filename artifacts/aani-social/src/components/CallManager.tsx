import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ChevronDown, Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff, Volume2, VolumeX, X } from 'lucide-react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { toast } from 'sonner';

import { supabase, supabasePublicKey, supabaseUrl } from '@/lib/supabase';
import { fetchBlockRelationship } from '@/lib/blockState';
import FitSingleLineName from '@/components/FitSingleLineName';
import ProfileAvatar from '@/components/ProfileAvatar';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  makeCallPeerFromProfile,
  resolveIncomingCallPeer,
  type CallPeer,
  type CallPeerProfile,
} from '@/lib/callPeer';
import {
  CALL_RING_TIMEOUT_SECONDS,
  callRingDeadline,
  isIncomingCallUsable,
  parseCallSession,
  sessionBelongsToUser,
  shouldPresentIncomingCall,
  terminalStatusForSession,
  type CallSessionRow,
} from '@/lib/callSessions';
import {
  createIceCandidateStore,
  iceCandidateKey,
  isValidIceCandidate,
  parseStoredIceCandidates,
  shouldApplyIceCandidateNow,
} from '@/lib/callIce';
import {
  commitOutgoingCall,
  performAcceptCallSession,
  verifyCreatedCallSession,
  type AcceptCallSessionResult,
} from '@/lib/callFlow';
import {
  createCallAudioRouter,
  createWebSpeakerRouter,
  type CallAudioNativeBridge,
  type CallAudioRouter,
} from '@/lib/callAudioRoute';
import { createNativeCallAudioBridge } from '@/lib/callAudioNative';
import {
  addNativeCallListener,
  consumeNativeCallAction,
  endNativeCall,
  getNativePlatform,
  readNativeVoipToken,
  resolveNativeCallAnswer,
  syncNativeAuthSession,
  type NativeCallAction,
} from '@/lib/nativeCallBridge';
import { registerVoipTokenForNative } from '@/lib/pushNotifications';
import { displayName, type Profile } from '@/lib/types';

export const OPEN_CALL_PICKER_EVENT = 'aani:open-call-picker';
export const OPEN_INCOMING_CALL_EVENT = 'aani:open-incoming-call';
export const CALL_LOG_EVENT = 'aani:call-log';
const START_CALL_EVENT = 'aani:start-call';

export type CallMode = 'audio' | 'video';
export type CallLogOutcome = 'completed' | 'declined' | 'missed' | 'busy';
export type CallLogEventDetail = {
  callId: string;
  recipientId: string;
  mode: CallMode;
  outcome: CallLogOutcome;
  durationSeconds: number;
};

export function openCallPicker(contact?: Profile | null): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_CALL_PICKER_EVENT, { detail: { contact } }));
}

export function startCallNow(mode: CallMode, contact?: Profile | null): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(START_CALL_EVENT, { detail: { mode, contact } }));
}

type CallPhase = 'outgoing' | 'incoming' | 'active';
type CallTerminalStatus = 'declined' | 'no-answer' | 'busy' | 'ended';
type CallSignalType = 'offer' | 'answer' | 'ice-candidate' | 'hangup' | 'decline-call' | 'ringing-ack' | 'busy-call';

type CallUiState = {
  callId: string;
  phase: CallPhase;
  mode: CallMode;
  peer: CallPeer;
  offer: RTCSessionDescriptionInit | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
  speakerOn: boolean;
  ringing: boolean;
  accepting: boolean;
  dismissing: boolean;
  terminalStatus: CallTerminalStatus | null;
  accepted: boolean;
  isInitiator: boolean;
  finalDurationSeconds: number | null;
  startedAt: number | null;
  /** وقت انتهاء صلاحية رنين المكالمة الواردة (ms)؛ بعده لا تُقبل. */
  ringExpiresAt: number | null;
};

type CallSignal = {
  type: CallSignalType;
  callId: string;
  from: string;
  to: string;
  mode?: CallMode;
  name?: string;
  username?: string;
  avatarUrl?: string | null;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  reason?: string;
  renegotiate?: boolean;
};

type OutgoingCallSignal = Omit<CallSignal, 'from' | 'to'> & { to: string };

const CALL_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const CALL_STYLES = `
.aani-call-layer{position:fixed;inset:0;z-index:12000;color:#fff;font-family:inherit;direction:rtl}
.aani-call-backdrop{position:absolute;inset:0;background:rgba(4,7,12,.65);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);animation:aani-call-fade-in .18s ease both}
.aani-call-sheet-wrap{position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:center;padding:12px 12px max(12px,env(safe-area-inset-bottom));}
.aani-call-sheet{position:relative;width:min(100%,440px);padding:12px 16px 18px;border:1px solid rgba(255,255,255,.14);border-radius:24px;background:rgba(28,32,39,.86);box-shadow:0 24px 80px rgba(0,0,0,.4);backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);animation:aani-call-sheet-in .22s cubic-bezier(.2,.75,.25,1) both}
.aani-call-sheet-handle{width:38px;height:4px;margin:0 auto 13px;border-radius:99px;background:rgba(255,255,255,.36);touch-action:none}
.aani-call-sheet-title{margin:0 36px 12px 0;text-align:center;font-size:16px;font-weight:700;}
.aani-call-sheet-close{position:absolute;top:14px;right:14px;width:34px;height:34px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.1);border-radius:50%;background:rgba(255,255,255,.08);color:#fff}
.aani-call-options{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.aani-call-option{min-height:86px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;border:1px solid rgba(255,255,255,.1);border-radius:18px;background:rgba(255,255,255,.055);color:#fff;font:inherit;font-size:14px;font-weight:600;transition:background .16s,border-color .16s,transform .16s}
.aani-call-option:active{transform:scale(.98);background:rgba(255,255,255,.11)}
.aani-call-option-icon{width:38px;height:38px;display:grid;place-items:center;border-radius:50%;background:rgba(255,255,255,.1)}
.aani-call-overlay{position:absolute;inset:0;box-sizing:border-box;width:100%;height:100%;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:calc(30px + env(safe-area-inset-top)) 22px calc(30px + env(safe-area-inset-bottom));background:rgba(7,10,16,.78);backdrop-filter:blur(30px);-webkit-backdrop-filter:blur(30px);animation:aani-call-fade-in .2s ease both}
.aani-call-overlay-video{background:#080a0d}
.aani-call-layer-outgoing,.aani-call-layer-incoming{z-index:9999}
.aani-call-overlay-outgoing{justify-content:center;padding:0;background:rgba(5,5,8,.88);backdrop-filter:blur(30px) saturate(150%);-webkit-backdrop-filter:blur(30px) saturate(150%)}
.aani-call-overlay-incoming{justify-content:center;padding:0;background:rgba(5,5,8,.85);backdrop-filter:blur(30px) saturate(150%);-webkit-backdrop-filter:blur(30px) saturate(150%)}
.aani-call-overlay-dismissing{animation:aani-call-dismiss .25s ease forwards}
.aani-call-overlay-terminal-dismissing{animation:aani-call-terminal-dismiss .6s ease forwards}
.aani-call-overlay-ended-dismissing{animation:aani-call-ended-dismiss .65s ease forwards}
.aani-call-outgoing-content,.aani-call-incoming-content{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:25px;text-align:center}
.aani-call-outgoing-avatar-wrap{position:relative;z-index:1;width:110px;height:110px;display:grid;place-items:center;border-radius:50%;animation:aani-call-intense-glow 3s ease-in-out infinite}
.aani-call-outgoing-avatar-wrap.is-red-glow{animation:aani-call-red-glow 1.8s ease-in-out infinite}
.aani-call-outgoing-avatar-wrap.is-red-glow .aani-call-avatar-outgoing{border-color:rgba(255,59,48,.5);box-shadow:inset 0 0 20px rgba(255,59,48,.08),0 0 18px rgba(255,59,48,.2)}
.aani-call-avatar-outgoing{position:relative;width:110px;height:110px;border:2px solid rgba(255,255,255,.4);box-shadow:inset 0 0 20px rgba(255,255,255,.15),0 15px 35px rgba(0,0,0,.8),0 5px 15px rgba(0,0,0,.6),0 0 10px rgba(255,255,255,.2)}
.aani-call-avatar-outgoing::after{content:'';position:absolute;inset:0;border-radius:50%;background:linear-gradient(135deg,rgba(255,255,255,.4) 0%,rgba(255,255,255,0) 50%);pointer-events:none}
.aani-call-person{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;margin-top:0}
.aani-call-person-outgoing,.aani-call-person-incoming{gap:25px;margin:0}
.aani-call-avatar{width:132px;height:132px;display:grid;place-items:center;overflow:hidden;border:1px solid rgba(255,255,255,.22);border-radius:50%;background:linear-gradient(145deg,#394654,#171c24);box-shadow:0 12px 50px rgba(0,0,0,.3);font-size:44px;font-weight:700}
.aani-call-avatar-outgoing{width:110px;height:110px;border:2px solid rgba(255,255,255,.4);font-size:36px;box-shadow:inset 0 0 20px rgba(255,255,255,.15),0 15px 35px rgba(0,0,0,.8),0 5px 15px rgba(0,0,0,.6),0 0 10px rgba(255,255,255,.2)}
.aani-call-avatar-incoming{border:2px solid rgba(255,255,255,.5)}
.aani-call-avatar img{width:100%;height:100%;object-fit:cover}
.aani-call-avatar-outgoing img{filter:grayscale(1)}
.aani-call-name{margin:12px 0 0;font-size:25px;font-weight:700}
.aani-call-name-outgoing,.aani-call-name-incoming{margin:0;color:#fff;font-size:22px;font-weight:700;letter-spacing:-.3px;text-shadow:0 2px 10px rgba(0,0,0,.8)}
.aani-call-status{margin:0;color:rgba(255,255,255,.76);font-size:15px}
.aani-call-status-outgoing,.aani-call-status-incoming{display:flex;align-items:center;gap:2px;color:#bbb;font-size:16px;font-weight:400}
.aani-call-status-connecting{color:#fff}
.aani-call-status-terminal{font-weight:500}
.aani-call-status-terminal-declined{color:#ff3b30}
.aani-call-status-terminal-no-answer,.aani-call-status-terminal-busy{color:#bbb}
.aani-call-status-ended{color:#fff}
.aani-call-duration{color:#bbb;font-size:16px;font-variant-numeric:tabular-nums;opacity:0;transform:translateY(5px)}
.aani-call-duration.visible{animation:aani-call-duration-in .32s ease both}
.aani-call-dots span{animation:aani-call-dot-blink 1.4s infinite both}
.aani-call-dots span:nth-child(2){animation-delay:.2s}
.aani-call-dots span:nth-child(3){animation-delay:.4s}
.aani-call-timer{margin-top:4px;font-variant-numeric:tabular-nums;font-size:15px;color:rgba(255,255,255,.84)}
.aani-call-close{position:absolute;top:calc(16px + env(safe-area-inset-top));right:18px;z-index:4;width:40px;height:40px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.14);border-radius:50%;background:rgba(255,255,255,.1);color:#fff}
.aani-call-remote-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#111}
.aani-call-video-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.38),transparent 28%,transparent 65%,rgba(0,0,0,.62));pointer-events:none}
.aani-call-local-video{position:absolute;z-index:3;top:calc(18px + env(safe-area-inset-top));left:18px;width:min(30vw,126px);aspect-ratio:3/4;object-fit:cover;border:1px solid rgba(255,255,255,.45);border-radius:18px;background:#20242a;box-shadow:0 8px 28px rgba(0,0,0,.35);touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}
.aani-call-local-video.is-dragging{cursor:grabbing}
.aani-call-controls{position:absolute;z-index:3;bottom:calc(34px + env(safe-area-inset-bottom));left:0;right:0;display:flex;align-items:center;justify-content:center;gap:18px}
.aani-call-controls.aani-call-controls-fading{opacity:0;transform:translate(-50%,20px);transition:opacity .35s ease,transform .35s ease;pointer-events:none}
.aani-call-controls-outgoing{left:50%;right:auto;bottom:40px;display:inline-flex;width:max-content;gap:20px;padding:10px 24px;transform:translateX(-50%);border:1px solid rgba(255,255,255,.12);border-radius:100px;background:rgba(255,255,255,.08);box-shadow:0 8px 32px rgba(0,0,0,.45);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%)}
.aani-call-controls-incoming{left:50%;right:auto;bottom:40px;display:inline-flex;width:max-content;gap:20px;padding:10px 24px;transform:translateX(-50%);direction:ltr;border:1px solid rgba(255,255,255,.12);border-radius:100px;background:rgba(255,255,255,.08);box-shadow:0 8px 32px rgba(0,0,0,.45);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%)}
.aani-call-controls-incoming.is-accepting,.aani-call-controls-incoming.is-dismissing{pointer-events:none;opacity:.6}
.aani-call-control{width:58px;height:58px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.16);border-radius:50%;background:rgba(255,255,255,.16);color:#fff;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);transition:transform .2s ease,background .2s ease,filter .2s ease}
.aani-call-control-label{position:absolute;top:64px;white-space:nowrap;font-size:12px;color:rgba(255,255,255,.82)}
.aani-call-control-wrap{position:relative;display:flex;justify-content:center}
.aani-call-control.is-active{background:rgba(255,255,255,.28)}
.aani-call-control.is-end{width:66px;height:66px;border:0;background:#e5484d;transform:rotate(135deg)}
.aani-call-control.is-accept{width:66px;height:66px;border:0;background:#24a86a;transform:rotate(0)}
.aani-call-control.is-reject{width:66px;height:66px;border:0;background:#e5484d;transform:rotate(135deg)}
.aani-call-control-incoming{width:56px;height:56px;min-width:56px;min-height:56px;border:0;backdrop-filter:none;-webkit-backdrop-filter:none}
.aani-call-control-incoming.is-reject{background:#ff3b30;box-shadow:0 4px 16px rgba(255,59,48,.4);transform:none}
.aani-call-control-incoming.is-reject svg{transform:rotate(135deg)}
.aani-call-control-incoming.is-accept{background:#34c759;box-shadow:0 4px 16px rgba(52,199,89,.4);transform:none}
.aani-call-control-incoming.is-accept svg{transform:rotate(0)}
.aani-call-control-incoming:active{transform:scale(.92)}
.aani-call-control-incoming.is-reject:active,.aani-call-control-incoming.is-accept:active{transform:scale(.92)}
.aani-call-control-outgoing{position:relative;width:56px;height:56px;min-width:56px;min-height:56px;border:0;background:rgba(255,255,255,.15);color:#fff;backdrop-filter:none;-webkit-backdrop-filter:none}
.aani-call-control-outgoing:active{transform:scale(.92)}
.aani-call-control-outgoing.is-muted{background:rgba(255,255,255,.25);color:#ff3b30}
.aani-call-control-outgoing.is-muted::after{content:'';position:absolute;width:30px;height:2.5px;border-radius:2px;background:#ff3b30;transform:rotate(-45deg);box-shadow:0 0 4px rgba(0,0,0,.5)}
.aani-call-control-outgoing.is-end{width:56px;height:56px;min-width:56px;min-height:56px;background:#ff3b30;color:#fff;box-shadow:0 4px 16px rgba(255,59,48,.4);transform:none}
.aani-call-control-outgoing.is-end:active{filter:brightness(.85);transform:scale(.92)}
.aani-call-control-outgoing.is-end svg{transform:rotate(135deg)}
.aani-call-actions-note{position:absolute;bottom:calc(116px + env(safe-area-inset-bottom));z-index:2;color:rgba(255,255,255,.76);font-size:14px;text-align:center}
@keyframes aani-call-fade-in{from{opacity:0}to{opacity:1}}
@keyframes aani-call-sheet-in{from{opacity:.7;transform:translateY(26px)}to{opacity:1;transform:translateY(0)}}
@keyframes aani-call-intense-glow{0%,100%{box-shadow:0 0 20px 2px rgba(255,255,255,.4),0 0 50px 10px rgba(255,255,255,.1);background:radial-gradient(circle,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 70%)}50%{box-shadow:0 0 30px 5px rgba(255,255,255,.8),0 0 80px 20px rgba(255,255,255,.4),0 0 150px 40px rgba(255,255,255,.15);background:radial-gradient(circle,rgba(255,255,255,.2) 0%,rgba(255,255,255,0) 70%)}}
@keyframes aani-call-dot-blink{0%,80%,100%{opacity:.2}40%{opacity:1}}
@keyframes aani-call-dismiss{to{opacity:0;transform:scale(.96)}}
@keyframes aani-call-terminal-dismiss{to{opacity:0;transform:scale(.96)}}
@keyframes aani-call-ended-dismiss{to{opacity:0;transform:scale(.96)}}
@keyframes aani-call-duration-in{to{opacity:1;transform:translateY(0)}}
@keyframes aani-call-red-glow{0%,100%{box-shadow:0 0 18px 3px rgba(255,59,48,.18),0 0 42px 8px rgba(255,59,48,.08)}50%{box-shadow:0 0 27px 5px rgba(255,59,48,.42),0 0 70px 16px rgba(255,59,48,.18)}}
@media(min-width:700px){.aani-call-sheet-wrap{align-items:center}.aani-call-overlay{padding-left:40px;padding-right:40px}.aani-call-controls{gap:24px}.aani-call-overlay-outgoing,.aani-call-overlay-incoming{padding:0}.aani-call-controls-outgoing,.aani-call-controls-incoming{gap:20px}}
.aani-call-overlay-active-audio{gap:16px;background:rgba(5,5,8,.90);backdrop-filter:blur(35px) saturate(150%);-webkit-backdrop-filter:blur(35px) saturate(150%)}
.aani-call-overlay-active-audio .aani-call-person{gap:8px;margin:0}
.aani-call-overlay-active-audio .aani-call-name{margin:0}
.aani-call-avatar-active{width:110px;height:110px;border:2px solid rgba(255,255,255,.4);font-size:36px;box-shadow:0 0 18px rgba(255,255,255,.14);animation:aani-call-calm-glow 4s ease-in-out infinite}
.aani-call-overlay-active-audio .aani-call-name{font-size:20px}
.aani-call-timer-active{color:#34c759;font-size:17px;font-weight:600;animation:aani-call-timer-pulse 1.8s ease-in-out infinite}
.aani-call-controls-active{left:50%;right:auto;bottom:calc(40px + env(safe-area-inset-bottom));display:inline-flex;width:max-content;max-width:calc(100% - 24px);gap:10px;padding:10px 14px;transform:translateX(-50%);border:1px solid rgba(255,255,255,.12);border-radius:100px;background:rgba(255,255,255,.08);box-shadow:0 8px 32px rgba(0,0,0,.35);backdrop-filter:blur(20px) saturate(150%);-webkit-backdrop-filter:blur(20px) saturate(150%)}
.aani-call-controls-active .aani-call-control{width:52px;height:52px;min-width:52px;min-height:52px}
.aani-call-controls-active .aani-call-control.is-end{background:#ff3b30;color:#fff;border:0;transform:none}
.aani-call-controls-active .aani-call-control.is-end svg{transform:none}
.aani-call-controls-active .aani-call-control.is-end:active{transform:scale(.92)}
.aani-call-controls-active .aani-call-control.is-muted{position:relative;color:#ff3b30}
.aani-call-controls-active .aani-call-control.is-muted::after{content:'';position:absolute;width:28px;height:2px;border-radius:2px;background:#ff3b30;transform:rotate(-45deg);box-shadow:0 0 4px rgba(0,0,0,.55)}
.aani-call-local-video-audio{top:auto;left:auto;right:18px;bottom:calc(112px + env(safe-area-inset-bottom));width:min(28vw,112px);aspect-ratio:3/4}
@keyframes aani-call-calm-glow{0%,100%{box-shadow:0 0 14px 2px rgba(255,255,255,.12),0 0 34px 5px rgba(255,255,255,.05)}50%{box-shadow:0 0 25px 4px rgba(255,255,255,.28),0 0 60px 12px rgba(255,255,255,.1)}}
@keyframes aani-call-timer-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.82;transform:scale(1.035)}}
@media(max-width:360px){.aani-call-controls-active{gap:6px;padding:9px 10px}.aani-call-controls-active .aani-call-control{width:48px;height:48px;min-width:48px;min-height:48px}}
.aani-call-overlay{transform-origin:top right;transition:top .28s cubic-bezier(.2,.75,.25,1),right .28s cubic-bezier(.2,.75,.25,1),bottom .28s cubic-bezier(.2,.75,.25,1),left .28s cubic-bezier(.2,.75,.25,1),width .28s cubic-bezier(.2,.75,.25,1),height .28s cubic-bezier(.2,.75,.25,1),border-radius .28s ease,box-shadow .28s ease,opacity .28s ease,transform .28s ease}
.aani-call-layer-minimized{pointer-events:none}
.aani-call-minimize{position:absolute;top:calc(20px + env(safe-area-inset-top));right:20px;z-index:5;width:42px;height:42px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.22);border-radius:50%;background:rgba(255,255,255,.16);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.24);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);transition:transform .18s ease,background .18s ease}
.aani-call-minimize:active{transform:scale(.92);background:rgba(255,255,255,.28)}
.aani-call-ui-hidden .aani-call-controls{opacity:0;transform:translate(-50%,16px);pointer-events:none;transition:opacity .3s ease,transform .3s ease}
.aani-call-ui-hidden .aani-call-minimize{opacity:0;transform:translateY(-8px);pointer-events:none;transition:opacity .3s ease,transform .3s ease}
.aani-call-overlay-minimized.is-dragging{transition:none;cursor:grabbing}
.aani-call-overlay-minimized{top:calc(20px + env(safe-area-inset-top));right:16px;bottom:auto;left:calc(100% - 146px);width:130px;height:190px;min-height:0;padding:0;overflow:hidden;transform:scale(.98);opacity:.98;border:1px solid rgba(255,255,255,.22);border-radius:20px;background:rgba(30,33,36,.98);box-shadow:0 18px 48px rgba(0,0,0,.48),0 4px 12px rgba(255,255,255,.08) inset;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);pointer-events:auto;cursor:pointer;touch-action:none}
.aani-call-layer-minimized.aani-call-overlay-video{background:transparent}
.aani-call-overlay-minimized.aani-call-overlay-video{background:#202223}
.aani-call-overlay-minimized .aani-call-controls,.aani-call-overlay-minimized .aani-call-minimize{display:none!important}
.aani-call-overlay-minimized .aani-call-local-video{top:auto;left:auto;right:8px;bottom:8px;width:42px;aspect-ratio:3/4;border-radius:10px}
.aani-call-overlay-minimized .aani-call-video-shade{background:linear-gradient(180deg,rgba(0,0,0,.32),transparent 40%,rgba(0,0,0,.18))}
.aani-call-overlay-minimized .aani-call-person[style]{top:8px!important;right:8px!important;bottom:auto!important;left:8px!important;gap:2px!important}
.aani-call-overlay-minimized .aani-call-person[style] .aani-call-name{max-width:100%;font-size:11px!important}
.aani-call-overlay-minimized .aani-call-person[style] .aani-call-timer{font-size:10px!important}
.aani-call-overlay-minimized .aani-call-person{gap:3px;margin:0}
.aani-call-overlay-minimized .aani-call-avatar-active{width:60px;height:60px;font-size:22px}
.aani-call-overlay-minimized .aani-call-name{margin:0;font-size:12px}
.aani-call-overlay-minimized .aani-call-timer,.aani-call-overlay-minimized .aani-call-status{font-size:10px}
.aani-call-overlay-minimized .aani-call-outgoing-content,.aani-call-overlay-minimized .aani-call-incoming-content{gap:7px}
.aani-call-overlay-minimized .aani-call-outgoing-avatar-wrap{width:66px;height:66px}
.aani-call-overlay-minimized .aani-call-avatar-outgoing{width:60px;height:60px;font-size:22px}
`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCallSignal(value: unknown): value is CallSignal {
  if (!isRecord(value)
    || typeof value.callId !== 'string'
    || value.callId.length > 160
    || typeof value.from !== 'string'
    || typeof value.to !== 'string') return false;
  if (value.type === 'offer' || value.type === 'answer') {
    return isRecord(value.description)
      && value.description.type === value.type
      && typeof value.description.sdp === 'string'
      && value.description.sdp.length <= 200_000
      && (value.type !== 'offer' || value.renegotiate === true || value.mode === 'audio' || value.mode === 'video')
      && (value.renegotiate === undefined || typeof value.renegotiate === 'boolean');
  }
  if (value.type === 'ice-candidate') {
    return isRecord(value.candidate)
      && typeof value.candidate.candidate === 'string'
      && (value.renegotiate === undefined || typeof value.renegotiate === 'boolean');
  }
  if (value.type === 'ringing-ack' || value.type === 'busy-call') return true;
  return (value.type === 'hangup' || value.type === 'decline-call')
    && (value.reason === undefined || typeof value.reason === 'string');
}

function formatCallDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

function createCallId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

export function CallAvatar({ peer, className = '' }: { peer: CallPeer; className?: string }) {
  // صورة الطرف الآخر: تُوقَّع وتنفّذ إعادة المحاولة/البديل الموحّد عبر
  // ProfileAvatar، فلا تبقى صورة مكسورة عند غياب الرابط أو فشل تحميلها.
  return (
    <div className={`aani-call-avatar ${className}`.trim()} aria-label={peer.name}>
      <ProfileAvatar src={peer.avatarUrl ?? null} alt="" className="h-full w-full object-cover" />
    </div>
  );
}

export default function CallManager({
  currentUserId,
  currentProfile,
  contact,
}: {
  currentUserId: string;
  currentProfile: Profile | null;
  contact: Profile | null;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [callState, setCallState] = useState<CallUiState | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [videoControlsVisible, setVideoControlsVisible] = useState(true);
  const [localPipExpanded, setLocalPipExpanded] = useState(false);
  const [isLocalPipDragging, setIsLocalPipDragging] = useState(false);
  const [isMinimizedDragging, setIsMinimizedDragging] = useState(false);
  const [localPipPosition, setLocalPipPosition] = useState<{ left: number; top: number } | null>(null);
  const [minimizedPosition, setMinimizedPosition] = useState<{ left: number; top: number } | null>(null);
  // مكالمة واردة تعرضها واجهة النظام (CallKit) وحدها: تبقى حالتها جاهزة للقبول
  // لكن لا تُرسم واجهة داخل التطبيق فوق واجهة النظام (لا تكرار).
  const [nativeHiddenCallId, setNativeHiddenCallId] = useState<string | null>(null);
  const callRef = useRef<CallUiState | null>(null);
  const contactRef = useRef<Profile | null>(contact);
  const externalContactRef = useRef<Profile | null>(contact);
  const currentProfileRef = useRef<Profile | null>(currentProfile);
  const inboxChannelRef = useRef<RealtimeChannel | null>(null);
  const inboxReadyRef = useRef(false);
  const acceptingCallRef = useRef<string | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const videoSenderRef = useRef<{ connection: RTCPeerConnection; sender: RTCRtpSender } | null>(null);
  const cameraToggleRef = useRef(false);
  const earlyCandidatesRef = useRef(new Map<string, Array<{ candidate: RTCIceCandidateInit; renegotiate: boolean }>>());
  const appliedCandidatesRef = useRef(new Map<string, Set<string>>());
  const handledNativeActionsRef = useRef(new Set<string>());
  const sessionReadyCallIdRef = useRef<string | null>(null);
  const iceStoreRef = useRef<ReturnType<typeof createIceCandidateStore> | null>(null);
  if (!iceStoreRef.current) {
    iceStoreRef.current = createIceCandidateStore(async (callId, candidate, renegotiate) => {
      const { data, error } = await supabase.rpc('aani_add_call_ice_candidate', {
        p_call_id: callId,
        p_candidate: candidate,
        p_renegotiate: renegotiate,
      });
      if (error) throw error;
      return data;
    });
  }
  const nativePresentedCallIdRef = useRef<string | null>(null);
  const pendingAutoAcceptRef = useRef<string | null>(null);
  const renegotiatingCallRef = useRef<string | null>(null);
  const remoteRenegotiationReadyRef = useRef<string | null>(null);
  const ringtoneTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const ringtoneContextRef = useRef<AudioContext | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const cameraFacingModeRef = useRef<'user' | 'environment'>('user');
  const videoUiTimeoutRef = useRef<number | null>(null);
  const videoControlsVisibleRef = useRef(true);
  const localPipDragRef = useRef<{ pointerId: number; startX: number; startY: number; startLeft: number; startTop: number; moved: boolean } | null>(null);
  const minimizedDragRef = useRef<{ pointerId: number; startX: number; startY: number; startLeft: number; startTop: number; moved: boolean } | null>(null);
  const previousPipTapRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const skipMinimizedClickRef = useRef(false);
  const receiveSignalRef = useRef<(payload: unknown) => void>(() => undefined);
  const applySessionRowRef = useRef<(rawRow: unknown) => void>(() => undefined);

  if (contact) externalContactRef.current = contact;
  contactRef.current = contact || externalContactRef.current;
  currentProfileRef.current = currentProfile;

  const setActiveCall = useCallback((next: CallUiState | null) => {
    callRef.current = next;
    setCallState(next);
  }, []);

  const revealVideoControls = useCallback(() => {
    videoControlsVisibleRef.current = true;
    setVideoControlsVisible(true);
    if (videoUiTimeoutRef.current !== null) window.clearTimeout(videoUiTimeoutRef.current);
    videoUiTimeoutRef.current = window.setTimeout(() => {
      videoControlsVisibleRef.current = false;
      setVideoControlsVisible(false);
      videoUiTimeoutRef.current = null;
    }, 4000);
  }, []);

  const toggleVideoControls = useCallback(() => {
    if (videoControlsVisibleRef.current) {
      videoControlsVisibleRef.current = false;
      setVideoControlsVisible(false);
      if (videoUiTimeoutRef.current !== null) window.clearTimeout(videoUiTimeoutRef.current);
      videoUiTimeoutRef.current = null;
    } else {
      revealVideoControls();
    }
  }, [revealVideoControls]);

  // مسار الصوت: يُطبَّق في النظام (AudioManager / AVAudioSession عبر Capacitor)
  // وعند غيابه يُستخدم setSinkId وحده. لا يُعتمد مستوى صوت عنصر HTML بديلاً عن
  // المسار، وحالة الزر لا تتغير إلا بعد تأكيد النظام.
  const callAudioRouterRef = useRef<CallAudioRouter | null>(null);
  const nativeAudioBridgeRef = useRef<Promise<CallAudioNativeBridge | null> | null>(null);
  const speakerToggleRef = useRef(false);

  const ensureCallAudioRouter = useCallback(async (): Promise<CallAudioRouter> => {
    const currentRouter = callAudioRouterRef.current;
    if (currentRouter) return currentRouter;
    if (!nativeAudioBridgeRef.current) {
      nativeAudioBridgeRef.current = createNativeCallAudioBridge().catch(() => null);
    }
    const native = await nativeAudioBridgeRef.current;
    if (callAudioRouterRef.current) return callAudioRouterRef.current;
    const created = createCallAudioRouter({
      native,
      web: createWebSpeakerRouter(
        () => remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> }) | null,
        typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices
          ? () => navigator.mediaDevices.enumerateDevices()
          : undefined,
      ),
      onError: error => console.warn('[calls] تعذر تحويل مخرج الصوت:', error),
    });
    callAudioRouterRef.current = created;
    return created;
  }, []);

  const resetAudioOutput = useCallback(async () => {
    // بدء المكالمة: السبيكر مغلق والمسار سماعة الأذن الداخلية.
    const router = await ensureCallAudioRouter();
    await router.start();
  }, [ensureCallAudioRouter]);

  /** تحرير موارد الصوت عند انتهاء المكالمة أو تدمير الواجهة. */
  const releaseAudioRoute = useCallback(async () => {
    const router = callAudioRouterRef.current;
    speakerToggleRef.current = false;
    if (!router) return;
    await router.stop().catch(() => undefined);
  }, []);

  const stopRingtone = useCallback(() => {
    if (ringtoneTimerRef.current !== null) window.clearInterval(ringtoneTimerRef.current);
    ringtoneTimerRef.current = null;
    const context = ringtoneContextRef.current;
    ringtoneContextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
  }, []);

  const playSoftRingtone = useCallback(() => {
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) return;
      let context = ringtoneContextRef.current;
      if (!context || context.state === 'closed') {
        context = new AudioContextConstructor();
        ringtoneContextRef.current = context;
      }
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const startAt = context.currentTime + 0.04;
      [0, 0.32].forEach((offset, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = index === 0 ? 520 : 660;
        gain.gain.setValueAtTime(0.0001, startAt + offset);
        gain.gain.exponentialRampToValueAtTime(0.045, startAt + offset + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + 0.28);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(startAt + offset);
        oscillator.stop(startAt + offset + 0.3);
      });
    } catch {
      /* قد يمنع المتصفح تشغيل الرنين قبل تفاعل المستخدم. */
    }
  }, []);

  const startRingtone = useCallback(() => {
    stopRingtone();
    playSoftRingtone();
    ringtoneTimerRef.current = window.setInterval(playSoftRingtone, 2400);
  }, [playSoftRingtone, stopRingtone]);

  /**
   * خزن مرشح ICE على الخادم للمكالمة. قبل نجاح حفظ جلسة المكالمة تُحجز
   * المرشحات محلياً ثم تُرسل فور تأكيد وجود الصف، فلا يضيع مرشح بسبب سباق
   * إنشاء الجلسة. كل مرشح مرتبط بـcall_id ومن يُرسله، والمرسل هو من يضيفه.
   */
  const persistIceCandidate = useCallback(async (
    callId: string,
    candidate: RTCIceCandidateInit,
    renegotiate: boolean,
  ) => {
    if (!callId || !isValidIceCandidate(candidate)) return 'error' as const;
    return iceStoreRef.current!.persist(callId, candidate, renegotiate, sessionReadyCallIdRef.current === callId);
  }, []);

  const flushPendingLocalCandidates = useCallback(async (callId: string): Promise<boolean> => {
    if (sessionReadyCallIdRef.current !== callId) return false;
    return iceStoreRef.current!.flush(callId);
  }, []);

  const sendSignal = useCallback(async (signal: OutgoingCallSignal) => {
    if (!signal.to || !signal.callId) throw new Error('بيانات المكالمة غير مكتملة.');
    // حالة المكالمة على الخادم تُحدَّث مع الإشارة اللحظية: Broadcast قد يضيع
    // (تطبيق مغلق/في الخلفية)، والسجل هو ما تستعيد منه الواجهة المكالمة.
    if (signal.type === 'hangup') {
      const reason = signal.reason || 'ended';
      void supabase.rpc('aani_end_call_session', { p_call_id: signal.callId, p_reason: reason })
        .then(() => undefined, () => undefined);
    } else if (signal.type === 'decline-call') {
      void supabase.rpc('aani_decline_call_session', { p_call_id: signal.callId })
        .then(() => undefined, () => undefined);
    } else if (signal.type === 'busy-call') {
      void supabase.rpc('aani_end_call_session', { p_call_id: signal.callId, p_reason: 'busy' })
        .then(() => undefined, () => undefined);
    } else if (signal.type === 'ice-candidate' && signal.candidate) {
      // حفظ الخادم للمرشح مسار موثوق مستقل عن Broadcast: يعيده المستلم عند
      // القبول إذا كان تطبيقه مغلقاً وقت إرسال المرشحات. لا يُرسل Broadcast
      // قبل أن يؤكد الخادم الحفظ (أو يُحجز قبل جهوزية الجلسة).
      const saved = await persistIceCandidate(signal.callId, signal.candidate, signal.renegotiate === true);
      if (saved === 'error' || saved === 'unauthorized') {
        throw new Error('تعذر حفظ مرشح الاتصال على الخادم.');
      }
      if (saved === 'queued' || saved === 'inactive') return;
    }
    // الإشارة تُرسل عبر الخادم: يتحقق من الهوية والاتجاه والحظر في الاتجاهين،
    // ثم ينشرها private=true في صندوق المستلم، فلا ينضم المرسل إلى صندوق غيره.
    const { error } = await supabase.rpc('aani_send_call_signal', {
      p_recipient: signal.to,
      p_payload: { ...signal, from: currentUserId },
    });
    if (error) {
      if (error.code === '42501' && /blocked/i.test(error.message)) {
        throw new Error('لا يمكن إجراء مكالمة مع هذا الحساب.');
      }
      throw new Error('تعذر إرسال إشارة المكالمة.');
    }
  }, [currentUserId, persistIceCandidate]);

  const finishCall = useCallback((reason = 'ended', notifyPeer = true) => {
    const activeCall = callRef.current;
    if (!activeCall) return;
    stopRingtone();
    // تحرير موارد الصوت (Audio Focus/جلسة الصوت) فلا يتسرب مسار مكالمة لاحقة.
    void releaseAudioRoute();
    // إغلاق إشعار/واجهة النظام (CallKit أو إشعار Android) للمكالمة المنتهية.
    void endNativeCall(activeCall.callId);
    if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
    dismissTimerRef.current = null;
    setActiveCall(null);
    setElapsedSeconds(0);
    setIsMinimized(false);
    const connection = peerConnectionRef.current;
    peerConnectionRef.current = null;
    videoSenderRef.current = null;
    remoteStreamRef.current = null;
    if (connection) {
      connection.ontrack = null;
      connection.onicecandidate = null;
      connection.onconnectionstatechange = null;
      connection.close();
    }
    const stream = localStreamRef.current;
    localStreamRef.current = null;
    stream?.getTracks().forEach(track => track.stop());
    earlyCandidatesRef.current.delete(activeCall.callId);
    appliedCandidatesRef.current.delete(activeCall.callId);
    iceStoreRef.current?.discard(activeCall.callId);
    if (sessionReadyCallIdRef.current === activeCall.callId) sessionReadyCallIdRef.current = null;
    if (nativePresentedCallIdRef.current === activeCall.callId) nativePresentedCallIdRef.current = null;
    if (pendingAutoAcceptRef.current === activeCall.callId) pendingAutoAcceptRef.current = null;
    setNativeHiddenCallId(current => (current === activeCall.callId ? null : current));
    if (renegotiatingCallRef.current === activeCall.callId) renegotiatingCallRef.current = null;
    if (remoteRenegotiationReadyRef.current === activeCall.callId) remoteRenegotiationReadyRef.current = null;
    if (notifyPeer) {
      void sendSignal({ type: 'hangup', callId: activeCall.callId, to: activeCall.peer.id, reason })
        .catch(error => console.warn('[calls] تعذر إرسال إنهاء المكالمة:', error));
    }
  }, [releaseAudioRoute, sendSignal, setActiveCall, stopRingtone]);

  const showTerminalStatus = useCallback((callId: string, status: CallTerminalStatus, notifyPeer = true) => {
    const activeCall = callRef.current;
    if (!activeCall || activeCall.callId !== callId || activeCall.terminalStatus || activeCall.dismissing) return;
    setIsMinimized(false);
    stopRingtone();
    void releaseAudioRoute();
    void endNativeCall(callId);
    if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
    if (status === 'no-answer' || (status === 'ended' && notifyPeer)) {
      void sendSignal({ type: 'hangup', callId, to: activeCall.peer.id, reason: status === 'no-answer' ? 'no-answer' : 'ended' })
        .catch(error => console.warn('[calls] تعذر إرسال إنهاء المكالمة:', error));
    }
    const finalDurationSeconds = status === 'ended' && activeCall.startedAt
      ? Math.max(0, Math.floor((Date.now() - activeCall.startedAt) / 1000))
      : null;
    setActiveCall({ ...activeCall, terminalStatus: status, ringing: false, accepting: false, finalDurationSeconds });
    if (finalDurationSeconds !== null) setElapsedSeconds(finalDurationSeconds);
    remoteVideoRef.current?.pause();
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    remoteAudioRef.current?.pause();
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    localVideoRef.current?.pause();
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    const connection = peerConnectionRef.current;
    peerConnectionRef.current = null;
    videoSenderRef.current = null;
    remoteStreamRef.current = null;
    if (connection) {
      connection.ontrack = null;
      connection.onicecandidate = null;
      connection.onconnectionstatechange = null;
      connection.close();
    }
    const stream = localStreamRef.current;
    localStreamRef.current = null;
    stream?.getTracks().forEach(track => track.stop());
    dismissTimerRef.current = window.setTimeout(() => {
      const currentCall = callRef.current;
      if (currentCall?.callId !== callId || currentCall.dismissing) return;
      setActiveCall({ ...currentCall, dismissing: true });
      dismissTimerRef.current = window.setTimeout(() => {
        const finishedCall = callRef.current;
        if (finishedCall?.callId !== callId) return;
        finishCall(status, false);
        if (!finishedCall.isInitiator || !finishedCall.terminalStatus || typeof window === 'undefined') return;
        const outcome: CallLogOutcome = finishedCall.terminalStatus === 'ended'
          ? 'completed'
          : finishedCall.terminalStatus === 'declined'
            ? 'declined'
            : finishedCall.terminalStatus === 'busy'
              ? 'busy'
              : 'missed';
        window.dispatchEvent(new CustomEvent<CallLogEventDetail>(CALL_LOG_EVENT, {
          detail: {
            callId: finishedCall.callId,
            recipientId: finishedCall.peer.id,
            mode: finishedCall.mode,
            outcome,
            durationSeconds: finishedCall.finalDurationSeconds || 0,
          },
        }));
      }, status === 'ended' ? 650 : 600);
    }, status === 'ended' ? 1500 : 2000);
  }, [finishCall, sendSignal, setActiveCall, stopRingtone, releaseAudioRoute]);

  const flushEarlyCandidates = useCallback(async (callId: string, connection: RTCPeerConnection) => {
    const candidates = earlyCandidatesRef.current.get(callId) || [];
    earlyCandidatesRef.current.delete(callId);
    const applied = appliedCandidatesRef.current.get(callId) || new Set<string>();
    for (const item of candidates) {
      const key = iceCandidateKey(item.candidate, item.renegotiate);
      if (!key || applied.has(key)) continue;
      try {
        await connection.addIceCandidate(item.candidate);
        applied.add(key);
      } catch (error) {
        console.warn('[calls] تعذر إضافة مرشح اتصال مبكر:', error);
      }
    }
    appliedCandidatesRef.current.set(callId, applied);
  }, []);

  /**
   * تطبيق مرشح بعيد واحد على اتصال المكالمة الصحيحة فقط: لا يُطبَّق مرشح
   * مكالمة أخرى ولا من طرف آخر، ولا يُكرر مرة ثانية، ومرشح إعادة التفاوض
   * ينتظر جولة التفاوض الجديدة.
   */
  const applyRemoteIceCandidate = useCallback(async (
    callId: string,
    remoteUserId: string,
    candidate: RTCIceCandidateInit,
    renegotiate: boolean,
    connectionOverride?: RTCPeerConnection | null,
  ) => {
    if (!isValidIceCandidate(candidate)) return;
    const active = callRef.current;
    if (!active || active.callId !== callId || active.peer.id !== remoteUserId || active.terminalStatus) return;
    const connection = connectionOverride ?? peerConnectionRef.current;
    if (!connection || (connectionOverride && peerConnectionRef.current && peerConnectionRef.current !== connection)) return;
    const key = iceCandidateKey(candidate, renegotiate);
    if (!key) return;
    const applied = appliedCandidatesRef.current.get(callId) || new Set<string>();
    if (applied.has(key)) return;
    const ready = remoteRenegotiationReadyRef.current === callId;
    if (shouldApplyIceCandidateNow({
      hasRemoteDescription: Boolean(connection.remoteDescription),
      renegotiate,
      renegotiationReady: ready,
    })) {
      try {
        await connection.addIceCandidate(candidate);
        applied.add(key);
        appliedCandidatesRef.current.set(callId, applied);
      } catch (error) {
        console.warn('[calls] تعذر إضافة مرشح اتصال:', error);
      }
      return;
    }
    const pending = earlyCandidatesRef.current.get(callId) || [];
    if (pending.length < 128 && !pending.some(item => iceCandidateKey(item.candidate, item.renegotiate) === key)) {
      earlyCandidatesRef.current.set(callId, [...pending, { candidate, renegotiate }]);
    }
  }, []);

  /**
   * جلب مرشحات الطرف الآخر المحفوظة على الخادم لمكالمة بعينها وتطبيقها:
   * هذا ما يعيد المرشحات التي أُرسلت أثناء إغلاق التطبيق ثم فُتح وقُبلت المكالمة.
   */
  const applyStoredRemoteCandidates = useCallback(async (
    callId: string,
    remoteUserId: string,
    connection: RTCPeerConnection,
  ): Promise<void> => {
    try {
      const { data, error } = await supabase.rpc('aani_list_call_ice_candidates', { p_call_id: callId });
      if (error) {
        console.warn('[calls] تعذر قراءة مرشحات المكالمة من الخادم:', error.code || error.message);
        return;
      }
      const rows = Array.isArray(data) ? data : data ? [data] : [];
      const candidates = parseStoredIceCandidates(rows, { callId, remoteUserId });
      for (const item of candidates) {
        if (peerConnectionRef.current && peerConnectionRef.current !== connection) return;
        if (callRef.current?.callId !== callId) return;
        await applyRemoteIceCandidate(callId, remoteUserId, item.candidate, item.renegotiate, connection);
      }
    } catch (error) {
      console.warn('[calls] تعذر قراءة مرشحات المكالمة من الخادم:', error);
    }
  }, [applyRemoteIceCandidate]);

  const createPeerConnection = useCallback((callId: string, peer: CallPeer): RTCPeerConnection => {
    peerConnectionRef.current?.close();
    videoSenderRef.current = null;
    remoteStreamRef.current = null;
    const connection = new RTCPeerConnection({ iceServers: CALL_ICE_SERVERS });
    peerConnectionRef.current = connection;
    connection.onicecandidate = event => {
      if (!event.candidate) {
        if (renegotiatingCallRef.current === callId) renegotiatingCallRef.current = null;
        return;
      }
      if (callRef.current?.callId !== callId) return;
      void sendSignal({
        type: 'ice-candidate',
        callId,
        to: peer.id,
        candidate: event.candidate.toJSON(),
        renegotiate: renegotiatingCallRef.current === callId,
      }).catch(error => console.warn('[calls] تعذر إرسال مرشح اتصال:', error));
    };
    connection.ontrack = event => {
      const currentCall = callRef.current;
      if (currentCall?.callId !== callId || currentCall.terminalStatus) return;
      const previousStream = remoteStreamRef.current;
      const remoteStream = event.streams[0] || previousStream || new MediaStream();
      if (previousStream && previousStream !== remoteStream) {
        previousStream.getTracks().forEach(track => {
          if (!remoteStream.getTracks().some(existingTrack => existingTrack.id === track.id)) remoteStream.addTrack(track);
        });
      }
      if (!remoteStream.getTracks().some(track => track.id === event.track.id)) remoteStream.addTrack(event.track);
      remoteStreamRef.current = remoteStream;
      const refreshRemoteStream = () => {
        const activeCall = callRef.current;
        if (activeCall?.callId === callId && !activeCall.terminalStatus) setActiveCall({ ...activeCall, remoteStream });
      };
      event.track.addEventListener('mute', refreshRemoteStream);
      event.track.addEventListener('unmute', refreshRemoteStream);
      event.track.addEventListener('ended', refreshRemoteStream);
      refreshRemoteStream();
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') {
        const activeCall = callRef.current;
        if (activeCall?.callId === callId && !activeCall.dismissing && !activeCall.terminalStatus) {
          setActiveCall({ ...activeCall, phase: 'active', accepting: false, dismissing: false, startedAt: activeCall.startedAt || Date.now() });
        }
      } else if (connection.connectionState === 'failed') {
        toast.error('انقطع الاتصال. حاول إجراء المكالمة مرة أخرى.');
        finishCall('connection-failed');
      }
    };
    return connection;
  }, [finishCall, sendSignal, setActiveCall]);

  // ملف المتصل من قاعدة البيانات وحدها: لا تُقرأ حالة التوثيق من إشارة المكالمة.
  // الفشل يعيد null فتُعرض الشارة بلا توثيق مع الاسم/المعرّف الاحتياطيين.
  const fetchCallPeerProfile = useCallback(async (userId: string): Promise<CallPeerProfile | null> => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, display_name, username, avatar_url, is_verified')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        console.warn('[calls] تعذر جلب ملف صاحب المكالمة:', error);
        return null;
      }
      return (data as CallPeerProfile | null) ?? null;
    } catch (error) {
      console.warn('[calls] تعذر جلب ملف صاحب المكالمة:', error);
      return null;
    }
  }, []);

  /**
   * حفظ جلسة المكالمة الصادرة على الخادم (offer + الحالة ringing)، والتحقق من
   * السجل العائد فعلاً: لا نجاح بلا صف صحيح مطابق لهذه المكالمة والمستلم.
   * المتصل ينتظر هذه النتيجة قبل إرسال أي إشعار أو إشارة عرض، فلا يوجد call_id
   * بلا جلسة يمكن استعادتها.
   */
  const createCallSessionOnServer = useCallback(async (
    callId: string,
    recipientId: string,
    mode: CallMode,
    offer: RTCSessionDescriptionInit,
  ): Promise<CallSessionRow | null> => {
    const profile = currentProfileRef.current;
    try {
      const { data, error } = await supabase.rpc('aani_create_call_session', {
        p_call_id: callId,
        p_recipient_id: recipientId,
        p_mode: mode,
        p_offer: { type: 'offer', sdp: offer.sdp || '' },
        p_caller_name: profile ? displayName(profile) : null,
        p_caller_username: profile?.username || null,
        p_caller_avatar_url: profile?.avatar_url || null,
      });
      if (error) {
        console.warn('[calls] تعذر حفظ جلسة المكالمة على الخادم:', error.code || error.message);
        return null;
      }
      const session = verifyCreatedCallSession(data, { callId, callerId: currentUserId, recipientId, mode });
      if (!session) {
        console.warn('[calls] جلسة المكالمة المحفوظة ناقصة أو غير مطابقة.');
        return null;
      }
      return session;
    } catch (error) {
      console.warn('[calls] تعذر حفظ جلسة المكالمة على الخادم:', error);
      return null;
    }
  }, [currentUserId]);

  /**
   * قبول المكالمة على الخادم مع الإجابة: يمنع قبول مكالمة منتهية أو مرفوضة.
   * النتيجة صريحة: نجاح بصف، أو رفض بسبب معروف (غير موجود/غير مصرح/شبكة/صف
   * غير صالح). null لم يعد نجاحاً.
   */
  const acceptCallSessionOnServer = useCallback(async (
    callId: string,
    answer: RTCSessionDescriptionInit,
  ): Promise<AcceptCallSessionResult> => {
    const outcome = await performAcceptCallSession(
      async params => {
        const result = await supabase.rpc('aani_accept_call_session', params);
        return { data: result.data, error: result.error };
      },
      callId,
      answer,
    );
    if (!outcome.ok) {
      console.warn('[calls] تعذر قبول جلسة المكالمة على الخادم:', outcome.reason);
    }
    return outcome;
  }, []);

  /**
   * عرض واجهة المكالمة الواردة من صف الجلسة الخادمي (offer محفوظ): يُستدعى عند
   * وصول تغيير Realtime للسجل، أو عند استعادة المكالمة بعد تشغيل التطبيق، أو
   * عند الضغط على إشعار المكالمة. لا يعرض واجهة ثانية للمكالمة نفسها.
   */
  const presentIncomingSession = useCallback(async (session: CallSessionRow): Promise<boolean> => {
    const existing = callRef.current;
    if (existing && existing.callId === session.call_id) return true;
    if (!shouldPresentIncomingCall(session, existing?.callId ?? null, currentUserId, Date.now())) return false;
    if (existing) {
      // مشغول بمكالمة أخرى: تُغلق هذه على الخادم بوصف busy.
      void supabase.rpc('aani_end_call_session', { p_call_id: session.call_id, p_reason: 'busy' })
        .then(() => undefined, () => undefined);
      return false;
    }
    const profile = await fetchCallPeerProfile(session.caller_id);
    const latest = callRef.current;
    if (latest) return latest.callId === session.call_id;
    if (!isIncomingCallUsable(session, currentUserId, Date.now())) return false;
    const peer = resolveIncomingCallPeer({
      from: session.caller_id,
      name: session.caller_name ?? undefined,
      username: session.caller_username ?? undefined,
      avatarUrl: session.caller_avatar_url,
    }, profile);
    setPickerOpen(false);
    setIsMinimized(false);
    setMinimizedPosition(null);
    setLocalPipPosition(null);
    setLocalPipExpanded(false);
    cameraFacingModeRef.current = 'user';
    if (nativePresentedCallIdRef.current === session.call_id) setNativeHiddenCallId(session.call_id);
    setActiveCall({
      callId: session.call_id,
      phase: 'incoming',
      mode: session.mode,
      peer,
      offer: session.offer ? { type: 'offer', sdp: session.offer.sdp } : null,
      localStream: null,
      remoteStream: null,
      muted: false,
      cameraOff: session.mode === 'audio',
      speakerOn: false,
      ringing: false,
      accepting: false,
      dismissing: false,
      terminalStatus: null,
      accepted: false,
      isInitiator: false,
      finalDurationSeconds: null,
      startedAt: null,
      ringExpiresAt: callRingDeadline(session),
    });
    startRingtone();
    // دليل وصول الرنين إلى الخادم فقط: لا يعني أن المستخدم أجاب.
    void supabase.rpc('aani_ringing_ack_call_session', { p_call_id: session.call_id })
      .then(() => undefined, () => undefined);
    return true;
  }, [currentUserId, fetchCallPeerProfile, setActiveCall, startRingtone]);

  /**
   * استعادة المكالمة من الخادم: عند تشغيل التطبيق من جديد أو العودة من
   * الخلفية أو الضغط على إشعار مكالمة. الرنين النشط يعيد واجهة القبول،
   * والمقبولة تعيد واجهة المكالمة الجارية.
   */
  const recoverActiveCall = useCallback(async (preferredCallId?: string): Promise<boolean> => {
    let raw: unknown[] = [];
    try {
      const { data, error } = await supabase.rpc('aani_get_active_call_session');
      if (error) {
        console.warn('[calls] تعذر قراءة جلسات المكالمات النشطة:', error.code || error.message);
        return false;
      }
      raw = Array.isArray(data) ? data : data ? [data] : [];
    } catch (error) {
      console.warn('[calls] تعذر قراءة جلسات المكالمات النشطة:', error);
      return false;
    }
    const sessions = raw
      .map(parseCallSession)
      .filter((session): session is CallSessionRow => Boolean(session) && sessionBelongsToUser(session, currentUserId));
    const target = preferredCallId
      ? sessions.find(session => session.call_id === preferredCallId)
      : sessions[0];
    if (!target) {
      // لا جلسة نشطة على الخادم: إن كانت هناك مكالمة مقبولة/جارية معروضة فقد
      // أُغلقت عليه (مثلاً بإخفاء أحد الطرفين)، فتُغلق الواجهة وتُنظَّف الموارد.
      const activeCall = callRef.current;
      if (activeCall && !activeCall.terminalStatus && (activeCall.phase === 'active' || activeCall.accepted)) {
        showTerminalStatus(activeCall.callId, 'ended', false);
      }
      return false;
    }

    if (target.recipient_id === currentUserId) {
      if (isIncomingCallUsable(target, currentUserId, Date.now())) {
        return presentIncomingSession(target);
      }
      return false;
    }

    // المتصل: مكالمة مقبولة بلا واجهة معروضة (أُعيد تشغيل التطبيق في أثنائها).
    if (target.caller_id === currentUserId && target.status === 'accepted' && !callRef.current) {
      const profile = await fetchCallPeerProfile(target.recipient_id);
      if (callRef.current) return true;
      const peer = makeCallPeerFromProfile({ ...(profile ?? {}), id: target.recipient_id });
      const acceptedAt = target.accepted_at ? Date.parse(target.accepted_at) : NaN;
      setActiveCall({
        callId: target.call_id,
        phase: 'active',
        mode: target.mode,
        peer,
        offer: null,
        localStream: null,
        remoteStream: null,
        muted: false,
        cameraOff: target.mode === 'audio',
        speakerOn: false,
        ringing: false,
        accepting: false,
        dismissing: false,
        terminalStatus: null,
        accepted: true,
        isInitiator: true,
        finalDurationSeconds: null,
        startedAt: Number.isFinite(acceptedAt) ? acceptedAt : Date.now(),
        ringExpiresAt: null,
      });
      await resetAudioOutput();
      return true;
    }
    return false;
  }, [currentUserId, fetchCallPeerProfile, presentIncomingSession, resetAudioOutput, setActiveCall, showTerminalStatus]);

  /**
   * تطبيق صف جلسة قادم من Realtime (أو من قراءة الخادم): عرض الوارد، وإكمال
   * الإجابة الفائتة للمتصل، وإغلاق الواجهة عند انتهاء المكالمة على الخادم.
   */
  const applySessionRow = useCallback((rawRow: unknown) => {
    const session = parseCallSession(rawRow);
    if (!session || !sessionBelongsToUser(session, currentUserId)) return;

    if (session.status === 'ringing') {
      if (session.recipient_id === currentUserId) void presentIncomingSession(session);
      return;
    }

    const activeCall = callRef.current;
    if (!activeCall || activeCall.callId !== session.call_id || activeCall.terminalStatus) return;

    if (session.status === 'accepted') {
      if (session.caller_id === currentUserId && session.answer && !activeCall.accepted) {
        // الإجابة وصلت عبر السجل بعد أن فاتت إشارة Broadcast: تُطبَّق كإشارة answer.
        receiveSignalRef.current({
          type: 'answer',
          callId: session.call_id,
          from: session.recipient_id,
          to: currentUserId,
          description: { type: 'answer', sdp: session.answer.sdp },
        });
      }
      return;
    }

    const terminal = terminalStatusForSession(session);
    if (!terminal) return;
    if (terminal === 'declined' || terminal === 'busy') {
      if (activeCall.phase === 'outgoing') showTerminalStatus(session.call_id, terminal, false);
      else finishCall(session.ended_reason || session.status, false);
      return;
    }
    if (terminal === 'no-answer') {
      showTerminalStatus(session.call_id, 'no-answer', false);
      return;
    }
    if (activeCall.phase === 'active' || activeCall.accepted) {
      showTerminalStatus(session.call_id, 'ended', false);
    } else {
      finishCall(session.ended_reason || 'ended', false);
    }
  }, [currentUserId, finishCall, presentIncomingSession, showTerminalStatus]);

  /**
   * تحديث Realtime لجلسة مكالمة: صف جديد يُطبَّق كما هو. أما غياب الصف عن
   * هذا المستخدم (DELETE، أو UPDATE أخرج الصف من سياسة القراءة لأن أحد
   * الطرفين أُخفي إدارياً) فيُغلق المكالمة الجارية ولا تُترك واجهة اتصال
   * بلا جلسة على الخادم.
   */
  const applySessionEvent = useCallback((payload: unknown) => {
    const change = payload && typeof payload === 'object'
      ? payload as { eventType?: unknown; new?: unknown; old?: unknown }
      : null;
    if (!change) return;
    const hasEventShape = typeof change.eventType === 'string' || 'new' in change || 'old' in change;
    if (!hasEventShape) {
      applySessionRow(change);
      return;
    }
    const nextRow = change.new && typeof change.new === 'object' ? change.new : null;
    if (nextRow && Object.keys(nextRow as Record<string, unknown>).length > 0) {
      applySessionRow(nextRow);
      return;
    }
    const removed = parseCallSession(change.old);
    const activeCall = callRef.current;
    if (!removed || !activeCall || activeCall.callId !== removed.call_id || activeCall.terminalStatus) return;
    if (activeCall.phase === 'active' || activeCall.accepted) {
      showTerminalStatus(activeCall.callId, 'ended', false);
    } else {
      finishCall('ended', false);
    }
  }, [applySessionRow, finishCall, showTerminalStatus]);

  const receiveSignal = useCallback(async (payload: unknown) => {
    if (!isCallSignal(payload) || payload.to !== currentUserId || payload.from === currentUserId) return;
    const activeCall = callRef.current;

    if (payload.type === 'offer') {
      if (activeCall && activeCall.callId !== payload.callId) {
        void sendSignal({ type: 'busy-call', callId: payload.callId, to: payload.from })
          .catch(error => console.warn('[calls] تعذر إرسال إشارة انشغال المكالمة:', error));
        return;
      }
      if (!payload.description || payload.description.type !== 'offer') return;
      if (payload.renegotiate) {
        if (!activeCall || activeCall.phase !== 'active' || activeCall.peer.id !== payload.from) return;
        const connection = peerConnectionRef.current;
        if (!connection) return;
        remoteRenegotiationReadyRef.current = null;
        renegotiatingCallRef.current = payload.callId;
        try {
          await connection.setRemoteDescription(payload.description);
          remoteRenegotiationReadyRef.current = payload.callId;
          await flushEarlyCandidates(payload.callId, connection);
          await applyStoredRemoteCandidates(payload.callId, payload.from, connection);
          const answer = await connection.createAnswer();
          await connection.setLocalDescription(answer);
          const localDescription = connection.localDescription;
          if (!localDescription) throw new Error('تعذر إنشاء إجابة تحديث الفيديو.');
          await sendSignal({
            type: 'answer',
            callId: payload.callId,
            to: payload.from,
            description: localDescription.toJSON(),
          });
        } catch (error) {
          console.warn('[calls] تعذر التفاوض على مسار الفيديو:', error);
          toast.error('تعذر تفعيل الفيديو لدى الطرف الآخر.');
        }
        return;
      }
      if (activeCall?.callId === payload.callId) {
        if (activeCall.phase === 'incoming') {
          void sendSignal({ type: 'ringing-ack', callId: payload.callId, to: payload.from })
            .catch(error => console.warn('[calls] تعذر تأكيد رنين المكالمة:', error));
        }
        return;
      }
      if (payload.mode !== 'audio' && payload.mode !== 'video') return;
      setPickerOpen(false);
      const profile = await fetchCallPeerProfile(payload.from);
      const relationship = await fetchBlockRelationship(payload.from);
      // حالة مجهولة أو حظر: لا تُعرض المكالمة الواردة (إخفاق مغلق).
      if (relationship !== 'none') return;
      const callAfterProfile = callRef.current;
      if (callAfterProfile) {
        if (callAfterProfile.callId !== payload.callId) {
          void sendSignal({ type: 'busy-call', callId: payload.callId, to: payload.from })
            .catch(error => console.warn('[calls] تعذر إرسال إشارة انشغال المكالمة:', error));
        }
        return;
      }
      const incomingCall: CallUiState = {
        callId: payload.callId,
        phase: 'incoming',
        mode: payload.mode,
        peer: resolveIncomingCallPeer(payload, profile),
        offer: payload.description,
        localStream: null,
        remoteStream: null,
        muted: false,
        cameraOff: payload.mode === 'audio',
        speakerOn: false,
        ringing: false,
        accepting: false,
        dismissing: false,
        terminalStatus: null,
        accepted: false,
        isInitiator: false,
        finalDurationSeconds: null,
        startedAt: null,
        ringExpiresAt: Date.now() + CALL_RING_TIMEOUT_SECONDS * 1000,
      };
      setIsMinimized(false);
      setMinimizedPosition(null);
      setLocalPipPosition(null);
      setLocalPipExpanded(false);
      cameraFacingModeRef.current = 'user';
      setActiveCall(incomingCall);
      startRingtone();
      void sendSignal({ type: 'ringing-ack', callId: payload.callId, to: payload.from })
        .catch(error => console.warn('[calls] تعذر تأكيد رنين المكالمة:', error));
      return;
    }

    if (payload.type === 'ringing-ack') {
      if (activeCall?.callId === payload.callId && activeCall.peer.id === payload.from && activeCall.phase === 'outgoing') {
        setActiveCall({ ...activeCall, ringing: true });
      }
      return;
    }

    if (payload.type === 'ice-candidate') {
      if (!payload.candidate) return;
      if (!activeCall || activeCall.callId !== payload.callId || activeCall.peer.id !== payload.from) return;
      await applyRemoteIceCandidate(payload.callId, payload.from, payload.candidate, payload.renegotiate === true);
      return;
    }

    if (payload.type === 'hangup' || payload.type === 'decline-call' || payload.type === 'busy-call') {
      earlyCandidatesRef.current.delete(payload.callId);
      if (activeCall?.callId !== payload.callId || activeCall.peer.id !== payload.from) return;
      if (payload.type === 'decline-call' || payload.reason === 'declined') {
        if (activeCall.phase === 'outgoing') showTerminalStatus(payload.callId, 'declined');
        else {
          toast.info('لم يتم قبول المكالمة.');
          finishCall(payload.reason || 'declined', false);
        }
      } else if (payload.type === 'busy-call' || payload.reason === 'busy') {
        if (activeCall.phase === 'outgoing') showTerminalStatus(payload.callId, 'busy');
        else {
          toast.info('المستخدم مشغول بمكالمة أخرى.');
          finishCall('busy', false);
        }
      } else if (payload.reason === 'permission-denied') {
        toast.info('تعذر على الطرف الآخر السماح باستخدام الميكروفون أو الكاميرا.');
        finishCall(payload.reason, false);
      } else if (activeCall.phase === 'active' || activeCall.accepted) {
        showTerminalStatus(payload.callId, 'ended', false);
      } else {
        finishCall(payload.reason || 'remote-ended', false);
      }
      return;
    }

    if (!activeCall || activeCall.callId !== payload.callId || activeCall.peer.id !== payload.from || activeCall.terminalStatus) return;

    if (payload.type === 'answer') {
      const connection = peerConnectionRef.current;
      if (!connection || !payload.description || payload.description.type !== 'answer') return;
      if (!activeCall.accepted) setActiveCall({ ...activeCall, accepted: true, ringing: false });
      const isRenegotiationAnswer = activeCall.phase === 'active' && connection.signalingState === 'have-local-offer';
      if (isRenegotiationAnswer) remoteRenegotiationReadyRef.current = null;
      try {
        await connection.setRemoteDescription(payload.description);
        if (isRenegotiationAnswer) remoteRenegotiationReadyRef.current = payload.callId;
        await flushEarlyCandidates(payload.callId, connection);
        await applyStoredRemoteCandidates(payload.callId, payload.from, connection);
      } catch (error) {
        console.error('[calls] تعذر تطبيق إجابة المكالمة:', error);
        toast.error('تعذر إنشاء الاتصال. حاول مرة أخرى.');
        finishCall('connection-failed');
      }
      return;
    }

  }, [applyRemoteIceCandidate, applyStoredRemoteCandidates, currentUserId, fetchCallPeerProfile, finishCall, flushEarlyCandidates, sendSignal, setActiveCall, showTerminalStatus, startRingtone]);

  receiveSignalRef.current = payload => { void receiveSignal(payload); };
  applySessionRowRef.current = payload => { applySessionEvent(payload); };

  useEffect(() => {
    inboxReadyRef.current = false;
    let cancelled = false;
    let activeChannel: RealtimeChannel | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;
    // قناة الصندوق خاصة دائماً (private: true): لا رجوع إلى قناة عامة، لأن
    // العام لا يمر بسياسات القراءة/الحظر. عند الفشل نعيد المحاولة بقناة خاصة.
    const connect = () => {
      if (cancelled) return;
      const channel = supabase
        .channel(`aani-call-user-${currentUserId}`, {
          config: { private: true, broadcast: { self: false } },
        })
        .on('broadcast', { event: 'signal' }, ({ payload }) => receiveSignalRef.current(payload))
        .subscribe(status => {
          if (cancelled) return;
          if (status === 'SUBSCRIBED') {
            attempt = 0;
            inboxReadyRef.current = true;
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            inboxReadyRef.current = false;
            if (retryTimer !== null) return;
            const delay = Math.min(8000, 800 * 2 ** Math.min(attempt, 4));
            attempt += 1;
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              if (cancelled) return;
              if (activeChannel) void supabase.removeChannel(activeChannel);
              connect();
            }, delay);
          }
        });
      activeChannel = channel;
      inboxChannelRef.current = channel;
    };
    connect();
    return () => {
      cancelled = true;
      inboxReadyRef.current = false;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (activeChannel && inboxChannelRef.current === activeChannel) inboxChannelRef.current = null;
      if (activeChannel) void supabase.removeChannel(activeChannel);
      activeChannel = null;
    };
  }, [currentUserId]);

  // اشتراك Realtime في سجل جلسات المكالمات: إشارة إضافية فوق Broadcast،
  // ومسار استعادة المكالمة الواردة التي فاتت إشارتها اللحظية.
  useEffect(() => {
    if (!currentUserId) return undefined;
    const channel = supabase
      .channel(`aani-call-sessions-${currentUserId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'call_sessions',
        filter: `recipient_id=eq.${currentUserId}`,
      }, payload => { applySessionRowRef.current(payload); })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'call_sessions',
        filter: `caller_id=eq.${currentUserId}`,
      }, payload => { applySessionRowRef.current(payload); })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  // استعادة المكالمة: عند تشغيل التطبيق من جديد، وعند العودة من الخلفية.
  useEffect(() => {
    if (!currentUserId) return undefined;
    void recoverActiveCall();
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void recoverActiveCall();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [currentUserId, recoverActiveCall]);

  // انتهاء صلاحية رنين المكالمة الواردة: تُغلق الواجهة وتُنهى الجلسة على
  // الخادم، فلا تبقى واجهة قبول لمكالمة لم تعد صالحة.
  useEffect(() => {
    const expiresAt = callState?.ringExpiresAt ?? null;
    if (!callState || callState.phase !== 'incoming' || !expiresAt || callState.terminalStatus || callState.accepting) return undefined;
    const callId = callState.callId;
    const delay = Math.max(0, expiresAt - Date.now());
    const timerId = window.setTimeout(() => {
      const active = callRef.current;
      if (!active || active.callId !== callId || active.phase !== 'incoming' || active.terminalStatus || active.accepting) return;
      showTerminalStatus(callId, 'no-answer', false);
    }, delay);
    return () => window.clearTimeout(timerId);
  }, [callState, showTerminalStatus]);

  const waitForInbox = useCallback(async () => {
    const deadline = Date.now() + 6000;
    while (!inboxReadyRef.current && Date.now() < deadline) {
      await new Promise(resolve => window.setTimeout(resolve, 80));
    }
    if (!inboxReadyRef.current) throw new Error('تعذر الاتصال بخدمة المكالمات الفورية.');
  }, []);

  const requestLocalMedia = useCallback(async (mode: CallMode): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('MEDIA_ACCESS_UNAVAILABLE');
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: mode === 'video' ? { facingMode: { ideal: cameraFacingModeRef.current } } : false,
    });
  }, []);

  const startCall = useCallback(async (mode: CallMode) => {
    const profile = contactRef.current;
    if (!profile) {
      toast.info('افتح محادثة مع الشخص الذي تريد الاتصال به أولاً.');
      return;
    }
    // قراءة واحدة داخل متغير محلي: الحارس على callRef.current مباشرةً يضيّق
    // نوعه إلى null لبقية الدالة رغم أن setActiveCall يعيد تعيينه لاحقاً.
    const existingCall = callRef.current;
    if (existingCall) {
      toast.info('لديك مكالمة جارية بالفعل.');
      return;
    }

    const peer = makeCallPeerFromProfile(profile);
    // حقيقة الحظر من الخادم وليس من الأزرار وحدها: لا مكالمة صادرة بين محظورين،
    // وفشل التحقق (RPC/شبكة) يمنع المكالمة بدلاً من اعتباره «لا حظر».
    const relationship = await fetchBlockRelationship(peer.id);
    if (relationship === 'unknown') {
      toast.error('تعذر التحقق من حالة الحظر. حاول مرة أخرى.');
      return;
    }
    if (relationship !== 'none') {
      toast.info('لا يمكن إجراء مكالمة مع هذا الحساب.');
      return;
    }
    const callId = createCallId();
    setPickerOpen(false);
    setMinimizedPosition(null);
    setLocalPipPosition(null);
    setLocalPipExpanded(false);
    cameraFacingModeRef.current = 'user';
    setActiveCall({
      callId,
      phase: 'outgoing',
      mode,
      peer,
      offer: null,
      localStream: null,
      remoteStream: null,
      muted: false,
      cameraOff: mode === 'audio',
      speakerOn: false,
      ringing: false,
      accepting: false,
      dismissing: false,
      terminalStatus: null,
      accepted: false,
      isInitiator: true,
      finalDurationSeconds: null,
      startedAt: null,
      ringExpiresAt: null,
    });

    let acquiredStream: MediaStream | null = null;
    try {
      acquiredStream = await requestLocalMedia(mode);
      if (callRef.current?.callId !== callId) {
        acquiredStream.getTracks().forEach(track => track.stop());
        return;
      }
      await resetAudioOutput();
      const callBeforeMediaReady = callRef.current;
      acquiredStream.getAudioTracks().forEach(track => {
        track.enabled = !(callBeforeMediaReady?.callId === callId && callBeforeMediaReady.muted);
      });
      localStreamRef.current = acquiredStream;
      await waitForInbox();
      if (callRef.current?.callId !== callId) {
        acquiredStream.getTracks().forEach(track => track.stop());
        if (localStreamRef.current === acquiredStream) localStreamRef.current = null;
        return;
      }
      const connection = createPeerConnection(callId, peer);
      acquiredStream.getTracks().forEach(track => {
        const sender = connection.addTrack(track, acquiredStream as MediaStream);
        if (track.kind === 'video') videoSenderRef.current = { connection, sender };
      });
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      if (callRef.current?.callId !== callId) {
        connection.close();
        acquiredStream.getTracks().forEach(track => track.stop());
        return;
      }
      const localDescription = connection.localDescription;
      if (!localDescription) throw new Error('تعذر إنشاء عرض المكالمة.');
      const activeCall = callRef.current;
      if (activeCall?.callId === callId) setActiveCall({ ...activeCall, localStream: acquiredStream, offer: localDescription.toJSON() });
      // حفظ الجلسة على الخادم مع نص العرض (offer) وانتظار تأكيد الصف: لا إشارة
      // عرض ولا حدث Push قبل وجود جلسة خادمية يمكن استعادتها برقم call_id.
      // حدث المكالمة يسجّله trigger الخادم في notification_outbox مع المعاملة نفسها،
      // فلا نُدرج سجلاً عاماً في notifications ولا رسالة وهمية في messages.
      const committed = await commitOutgoingCall({
        createSession: async () => {
          const created = await createCallSessionOnServer(callId, peer.id, mode, localDescription.toJSON());
          if (created) {
            sessionReadyCallIdRef.current = callId;
            // حفظ المرشحات المعلقة قبل إرسال العرض والإشعار؛ فشل الحفظ يفشل
            // إعداد الاتصال صراحةً بدل الادعاء بأن الجلسة قابلة للاستعادة.
            const flushed = await flushPendingLocalCandidates(callId);
            if (!flushed) throw new Error('تعذر حفظ مرشحات الاتصال على الخادم.');
          }
          return created;
        },
        isActive: () => callRef.current?.callId === callId,
        sendOffer: async () => {
          const callerProfile = currentProfileRef.current;
          await sendSignal({
            type: 'offer',
            callId,
            to: peer.id,
            mode,
            description: localDescription.toJSON(),
            name: callerProfile ? displayName(callerProfile) : '',
            username: callerProfile?.username || '',
            avatarUrl: callerProfile?.avatar_url || null,
          });
        },
        onSessionFailed: () => {
          toast.error('تعذر حفظ جلسة المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى.');
          finishCall('setup-failed', false);
        },
        onCancelled: () => {
          connection.close();
          acquiredStream?.getTracks().forEach(track => track.stop());
          if (localStreamRef.current === acquiredStream) localStreamRef.current = null;
        },
      });
      if (!committed) return;
    } catch (error) {
      acquiredStream?.getTracks().forEach(track => track.stop());
      if (localStreamRef.current === acquiredStream) localStreamRef.current = null;
      const permissionError = error instanceof Error && /NotAllowedError|PermissionDeniedError|SecurityError|Permission denied|MEDIA_ACCESS_UNAVAILABLE/i.test(`${error.name} ${error.message}`);
      if (permissionError) {
        toast.error('يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لإجراء المكالمة.');
      } else {
        console.error('[calls] تعذر بدء المكالمة:', error);
        toast.error(error instanceof Error && error.message.includes('خدمة المكالمات')
          ? error.message
          : 'تعذر بدء المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى.');
      }
      if (callRef.current?.callId === callId) finishCall('setup-failed', false);
    }
  }, [createCallSessionOnServer, createPeerConnection, currentUserId, finishCall, flushPendingLocalCandidates, requestLocalMedia, resetAudioOutput, sendSignal, setActiveCall, waitForInbox]);

  const acceptCall = useCallback(async () => {
    const incomingCall = callRef.current;
    if (!incomingCall || incomingCall.phase !== 'incoming' || !incomingCall.offer || incomingCall.accepting || incomingCall.dismissing) return;
    // حارس ضد نقرتين متتاليتين أثناء انتظار تحقق الحظر.
    if (acceptingCallRef.current === incomingCall.callId) return;
    acceptingCallRef.current = incomingCall.callId;
    const releaseAcceptGuard = () => {
      if (acceptingCallRef.current === incomingCall.callId) acceptingCallRef.current = null;
    };
    // لا قبول لمكالمة والحظر غير محقق: الحالة المجهولة تمنع القبول أيضاً.
    const relationship = await fetchBlockRelationship(incomingCall.peer.id);
    if (relationship === 'unknown') {
      releaseAcceptGuard();
      toast.error('تعذر التحقق من حالة الحظر. حاول مرة أخرى.');
      return;
    }
    if (relationship !== 'none') {
      releaseAcceptGuard();
      toast.info('لا يمكن إجراء مكالمة مع هذا الحساب.');
      finishCall('blocked', true);
      return;
    }
    if (callRef.current?.callId !== incomingCall.callId || callRef.current.phase !== 'incoming') {
      releaseAcceptGuard();
      return;
    }
    stopRingtone();
    setNativeHiddenCallId(null);
    setActiveCall({ ...incomingCall, accepting: true });
    let acquiredStream: MediaStream | null = null;
    let connection: RTCPeerConnection | null = null;
    /** إيقاف الاتصال الذي جرى إنشاؤه وتنظيف الميكروفون والكاميرا ومسار الصوت. */
    const cleanupTransport = () => {
      if (connection) {
        connection.ontrack = null;
        connection.onicecandidate = null;
        connection.onconnectionstatechange = null;
        connection.close();
      }
      if (peerConnectionRef.current === connection) peerConnectionRef.current = null;
      videoSenderRef.current = null;
      remoteStreamRef.current = null;
      acquiredStream?.getTracks().forEach(track => track.stop());
      if (localStreamRef.current === acquiredStream) localStreamRef.current = null;
      void releaseAudioRoute();
      void resolveNativeCallAnswer(incomingCall.callId, false);
    };
    try {
      acquiredStream = await requestLocalMedia(incomingCall.mode);
      if (callRef.current?.callId !== incomingCall.callId) {
        acquiredStream.getTracks().forEach(track => track.stop());
        return;
      }
      await resetAudioOutput();
      localStreamRef.current = acquiredStream;
      connection = createPeerConnection(incomingCall.callId, incomingCall.peer);
      acquiredStream.getTracks().forEach(track => {
        const sender = connection!.addTrack(track, acquiredStream as MediaStream);
        if (track.kind === 'video') videoSenderRef.current = { connection: connection!, sender };
      });
      await connection.setRemoteDescription(incomingCall.offer);
      await flushEarlyCandidates(incomingCall.callId, connection);
      // مرشحات المتصل المحفوظة على الخادم: تعيد ما أُرسل أثناء إغلاق تطبيقك.
      await applyStoredRemoteCandidates(incomingCall.callId, incomingCall.peer.id, connection);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      if (callRef.current?.callId !== incomingCall.callId) {
        cleanupTransport();
        return;
      }
      const localDescription = connection.localDescription;
      if (!localDescription) throw new Error('تعذر إنشاء إجابة المكالمة.');
      // القبول يُثبَّت على الخادم مع الإجابة: مكالمة انتهت صلاحيتها أو رُفضت
      // أو أُنهيت لا تُقبل، ولا يستطيع مستخدم غير المستلم قبولها. لا إجابة تُرسل
      // ولا تُعلن حالة قبول قبل نجاح الخادم.
      const outcome = await acceptCallSessionOnServer(incomingCall.callId, localDescription.toJSON());
      if (!outcome.ok) {
        cleanupTransport();
        if (callRef.current?.callId === incomingCall.callId) {
          if (outcome.reason === 'not_found') {
            toast.error('انتهت المكالمة أو لم تعد موجودة.');
            finishCall('not-found', false);
          } else if (outcome.reason === 'unauthorized') {
            toast.error('لا تملك صلاحية قبول هذه المكالمة.');
            finishCall('unauthorized', false);
          } else {
            toast.error('تعذر قبول المكالمة على الخادم. تحقق من الاتصال ثم حاول مرة أخرى.');
            finishCall('accept-failed', false);
          }
        }
        return;
      }
      if (outcome.session.status !== 'accepted') {
        cleanupTransport();
        if (callRef.current?.callId === incomingCall.callId) {
          const terminal = outcome.session.status === 'declined'
            ? 'declined'
            : outcome.session.status === 'busy'
              ? 'busy'
              : terminalStatusForSession(outcome.session) || 'no-answer';
          showTerminalStatus(incomingCall.callId, terminal, false);
        }
        return;
      }
      if (callRef.current?.callId !== incomingCall.callId) {
        cleanupTransport();
        return;
      }
      // الخادم قبل المكالمة: المرشحات التي جمعها الطرف الآخر تُحفظ الآن لتنضم
      // إلى جولة الاتصال الجديدة.
      sessionReadyCallIdRef.current = incomingCall.callId;
      if (!(await flushPendingLocalCandidates(incomingCall.callId))) {
        throw new Error('تعذر حفظ مرشحات الاتصال على الخادم.');
      }
      const currentCall = callRef.current;
      if (currentCall?.callId === incomingCall.callId) {
        setActiveCall({ ...currentCall, phase: 'incoming', accepting: true, localStream: acquiredStream, offer: null });
      }
      await sendSignal({
        type: 'answer',
        callId: incomingCall.callId,
        to: incomingCall.peer.id,
        description: localDescription.toJSON(),
      });
      // بعد نجاح الخادم وإرسال الإجابة: يُؤكَّد قبول CallKit فلا تبقى واجهة
      // «مقبولة» بلا اتصال فعلي.
      await resolveNativeCallAnswer(incomingCall.callId, true);
    } catch (error) {
      cleanupTransport();
      const permissionError = error instanceof Error && /NotAllowedError|PermissionDeniedError|SecurityError|Permission denied|MEDIA_ACCESS_UNAVAILABLE/i.test(`${error.name} ${error.message}`);
      if (permissionError) {
        toast.error('يرجى السماح بالوصول إلى الميكروفون أو الكاميرا من إعدادات المتصفح لقبول المكالمة.');
      } else {
        console.error('[calls] تعذر قبول المكالمة:', error);
        toast.error('تعذر قبول المكالمة. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى.');
      }
      if (callRef.current?.callId === incomingCall.callId) finishCall(permissionError ? 'permission-denied' : 'accept-failed');
    } finally {
      releaseAcceptGuard();
    }
  }, [acceptCallSessionOnServer, applyStoredRemoteCandidates, createPeerConnection, finishCall, flushEarlyCandidates, flushPendingLocalCandidates, releaseAudioRoute, requestLocalMedia, resetAudioOutput, sendSignal, setActiveCall, showTerminalStatus, stopRingtone]);

  const rejectOrEndCall = useCallback((reason = 'declined') => {
    const activeCall = callRef.current;
    if (!activeCall || activeCall.dismissing || activeCall.terminalStatus) return;
    if (reason === 'ended' && activeCall.phase === 'active') {
      showTerminalStatus(activeCall.callId, 'ended');
      return;
    }
    if (reason === 'declined' && activeCall.phase === 'incoming' && !activeCall.accepting) {
      stopRingtone();
      setActiveCall({ ...activeCall, dismissing: true });
      void sendSignal({ type: 'decline-call', callId: activeCall.callId, to: activeCall.peer.id, reason: 'declined' })
        .catch(error => console.warn('[calls] تعذر إرسال رفض المكالمة:', error));
      dismissTimerRef.current = window.setTimeout(() => {
        if (callRef.current?.callId === activeCall.callId) finishCall('declined', false);
      }, 250);
      return;
    }
    stopRingtone();
    setActiveCall({ ...activeCall, dismissing: true, startedAt: null });
    dismissTimerRef.current = window.setTimeout(() => {
      if (callRef.current?.callId === activeCall.callId) finishCall(reason);
    }, 250);
  }, [finishCall, sendSignal, setActiveCall, showTerminalStatus, stopRingtone]);

  const toggleMute = useCallback(() => {
    const activeCall = callRef.current;
    const stream = localStreamRef.current;
    if (!activeCall || activeCall.dismissing) return;
    const nextMuted = !activeCall.muted;
    stream?.getAudioTracks().forEach(track => { track.enabled = !nextMuted; });
    setActiveCall({ ...activeCall, muted: nextMuted });
  }, [setActiveCall]);

  const toggleCamera = useCallback(async () => {
    const activeCall = callRef.current;
    const stream = localStreamRef.current;
    const connection = peerConnectionRef.current;
    if (!activeCall || activeCall.phase !== 'active' || activeCall.dismissing || !stream || !connection || cameraToggleRef.current) return;
    cameraToggleRef.current = true;
    let cameraStream: MediaStream | null = null;
    let cameraTrack: MediaStreamTrack | null = null;
    let cameraSender: RTCRtpSender | null = null;
    let addedVideoSender = false;
    let addedLocalTrack = false;

    try {
      if (!activeCall.cameraOff) {
        cameraSender = videoSenderRef.current?.connection === connection
          ? videoSenderRef.current.sender
          : connection.getSenders().find(sender => sender.track?.kind === 'video') || null;
        if (cameraSender) {
          try {
            await cameraSender.replaceTrack(null);
          } catch (error) {
            console.warn('[calls] تعذر فصل مسار الفيديو قبل إيقاف الكاميرا:', error);
          }
        }
        if (localStreamRef.current !== stream) return;
        stream.getVideoTracks().forEach(track => {
          stream.removeTrack(track);
          track.stop();
        });
        const currentCall = callRef.current;
        if (currentCall?.callId === activeCall.callId) setActiveCall({ ...currentCall, cameraOff: true, localStream: stream });
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) throw new Error('MEDIA_ACCESS_UNAVAILABLE');
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacingModeRef.current } }, audio: false });
      cameraTrack = cameraStream.getVideoTracks()[0] || null;
      const currentCall = callRef.current;
      const currentStream = localStreamRef.current;
      if (!cameraTrack || !currentCall || currentCall.callId !== activeCall.callId || currentCall.phase !== 'active' || !currentStream || peerConnectionRef.current !== connection) {
        cameraStream.getTracks().forEach(track => track.stop());
        return;
      }

      cameraSender = videoSenderRef.current?.connection === connection
        ? videoSenderRef.current.sender
        : connection.getSenders().find(sender => sender.track?.kind === 'video') || null;
      if (!cameraSender && connection.signalingState !== 'stable') throw new Error('لا يمكن تحديث اتصال الفيديو أثناء تفاوض آخر.');

      currentStream.addTrack(cameraTrack);
      addedLocalTrack = true;
      if (cameraSender) {
        await cameraSender.replaceTrack(cameraTrack);
      } else {
        cameraSender = connection.addTrack(cameraTrack, currentStream);
        addedVideoSender = true;
      }
      if (callRef.current?.callId !== activeCall.callId || peerConnectionRef.current !== connection || localStreamRef.current !== currentStream) {
        currentStream.removeTrack(cameraTrack);
        cameraTrack.stop();
        return;
      }
      videoSenderRef.current = { connection, sender: cameraSender };
      const latestCall = callRef.current;
      if (latestCall?.callId === activeCall.callId) setActiveCall({ ...latestCall, cameraOff: false, localStream: currentStream });

      if (addedVideoSender) {
        renegotiatingCallRef.current = activeCall.callId;
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        if (callRef.current?.callId !== activeCall.callId || peerConnectionRef.current !== connection) return;
        const localDescription = connection.localDescription;
        if (!localDescription) throw new Error('تعذر إنشاء عرض الفيديو.');
        await sendSignal({
          type: 'offer',
          callId: activeCall.callId,
          to: activeCall.peer.id,
          renegotiate: true,
          description: localDescription.toJSON(),
        });
      }
    } catch (error) {
      if (renegotiatingCallRef.current === activeCall.callId) renegotiatingCallRef.current = null;
      if (cameraSender && peerConnectionRef.current === connection) {
        try {
          await cameraSender.replaceTrack(null);
          if (addedVideoSender && connection.signalingState === 'have-local-offer') {
            await connection.setLocalDescription({ type: 'rollback' });
          }
          if (addedVideoSender) connection.removeTrack(cameraSender);
        } catch (rollbackError) {
          console.warn('[calls] تعذر التراجع عن تحديث الفيديو:', rollbackError);
        }
      }
      if (cameraTrack) {
        if (addedLocalTrack) stream.removeTrack(cameraTrack);
        cameraTrack.stop();
      } else {
        cameraStream?.getTracks().forEach(track => track.stop());
      }
      if (addedVideoSender && videoSenderRef.current?.sender === cameraSender) videoSenderRef.current = null;
      const currentCall = callRef.current;
      if (currentCall?.callId === activeCall.callId) setActiveCall({ ...currentCall, cameraOff: true, localStream: stream });
      console.warn('[calls] تعذر تشغيل كاميرا المكالمة:', error);
      toast.error(/NotAllowedError|PermissionDeniedError|SecurityError|Permission denied|MEDIA_ACCESS_UNAVAILABLE/i.test(error instanceof Error ? `${error.name} ${error.message}` : String(error))
        ? 'يرجى السماح بالوصول إلى الكاميرا من إعدادات المتصفح لتشغيل الفيديو.'
        : 'تعذر تشغيل الكاميرا. تحقق من الأذونات واتصال الإنترنت ثم حاول مرة أخرى.');
    } finally {
      cameraToggleRef.current = false;
    }
  }, [sendSignal, setActiveCall]);

  const flipCamera = useCallback(async () => {
    const activeCall = callRef.current;
    const currentStream = localStreamRef.current;
    const connection = peerConnectionRef.current;
    if (!activeCall || activeCall.phase !== 'active' || activeCall.cameraOff || activeCall.dismissing || !currentStream || !connection || cameraToggleRef.current) return;
    cameraToggleRef.current = true;
    let cameraStream: MediaStream | null = null;
    let nextTrack: MediaStreamTrack | null = null;
    try {
      const nextFacingMode = cameraFacingModeRef.current === 'user' ? 'environment' : 'user';
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('MEDIA_ACCESS_UNAVAILABLE');
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: nextFacingMode } }, audio: false });
      nextTrack = cameraStream.getVideoTracks()[0] || null;
      const latestCall = callRef.current;
      if (!nextTrack || latestCall?.callId !== activeCall.callId || latestCall.phase !== 'active' || localStreamRef.current !== currentStream || peerConnectionRef.current !== connection) {
        cameraStream.getTracks().forEach(track => track.stop());
        return;
      }
      const sender = videoSenderRef.current?.connection === connection
        ? videoSenderRef.current.sender
        : connection.getSenders().find(candidate => candidate.track?.kind === 'video') || null;
      if (!sender) throw new Error('تعذر العثور على مسار الفيديو الحالي.');
      const previousTracks = currentStream.getVideoTracks();
      currentStream.addTrack(nextTrack);
      await sender.replaceTrack(nextTrack);
      if (callRef.current?.callId !== activeCall.callId || peerConnectionRef.current !== connection || localStreamRef.current !== currentStream) {
        currentStream.removeTrack(nextTrack);
        nextTrack.stop();
        return;
      }
      previousTracks.forEach(track => {
        currentStream.removeTrack(track);
        track.stop();
      });
      cameraFacingModeRef.current = nextFacingMode;
      const currentCall = callRef.current;
      if (currentCall?.callId === activeCall.callId) setActiveCall({ ...currentCall, localStream: currentStream });
    } catch (error) {
      if (nextTrack) {
        currentStream.removeTrack(nextTrack);
        nextTrack.stop();
      } else {
        cameraStream?.getTracks().forEach(track => track.stop());
      }
      console.warn('[calls] تعذر قلب كاميرا المكالمة:', error);
      toast.error(/NotAllowedError|PermissionDeniedError|SecurityError|Permission denied|MEDIA_ACCESS_UNAVAILABLE/i.test(error instanceof Error ? `${error.name} ${error.message}` : String(error))
        ? 'يرجى السماح بالوصول إلى الكاميرا لقلب اتجاه الفيديو.'
        : 'تعذر قلب الكاميرا. تحقق من دعم الكاميرا الخلفية ثم حاول مرة أخرى.');
    } finally {
      cameraToggleRef.current = false;
    }
  }, [setActiveCall]);

  const toggleSpeaker = useCallback(async () => {
    const activeCall = callRef.current;
    if (!activeCall || activeCall.dismissing || activeCall.terminalStatus) return;
    // ضغط متكرر أثناء التحويل: يُهمل حتى ينتهي التحويل الجاري.
    if (speakerToggleRef.current) return;
    speakerToggleRef.current = true;
    try {
      const router = await ensureCallAudioRouter();
      // لا تتغير الحالة إلا بعد نجاح التحويل الفعلي في النظام.
      const nextRoute = await router.toggle();
      if (!nextRoute) {
        toast.error('تعذر تحويل مخرج الصوت. تحقق من إعدادات الصوت ثم حاول مرة أخرى.');
        return;
      }
      const currentCall = callRef.current;
      if (currentCall?.callId === activeCall.callId && !currentCall.terminalStatus) {
        setActiveCall({ ...currentCall, speakerOn: nextRoute === 'speaker' });
        return;
      }
      // انتهت المكالمة أثناء التحويل: أعد المسار الافتراضي فوراً.
      await router.stop();
    } catch (error) {
      console.warn('[calls] تعذر تحويل مخرج الصوت:', error);
      toast.error('تعذر تحويل مخرج الصوت. حاول مرة أخرى.');
    } finally {
      speakerToggleRef.current = false;
    }
  }, [ensureCallAudioRouter, setActiveCall]);

  const showActiveVideo = Boolean(callState && callState.phase === 'active' && !callState.terminalStatus && (
    (!callState.cameraOff && callState.localStream?.getVideoTracks().some(track => track.readyState === 'live' && track.enabled))
    || callState.remoteStream?.getVideoTracks().some(track => track.readyState === 'live' && !track.muted)
  ));

  useEffect(() => {
    if (!showActiveVideo || isMinimized) {
      videoControlsVisibleRef.current = true;
      setVideoControlsVisible(true);
      if (videoUiTimeoutRef.current !== null) window.clearTimeout(videoUiTimeoutRef.current);
      videoUiTimeoutRef.current = null;
      return;
    }
    revealVideoControls();
    return () => {
      if (videoUiTimeoutRef.current !== null) window.clearTimeout(videoUiTimeoutRef.current);
      videoUiTimeoutRef.current = null;
    };
  }, [isMinimized, revealVideoControls, showActiveVideo]);

  useEffect(() => {
    if (!callState || callState.phase !== 'active' || !callState.startedAt || callState.terminalStatus) {
      setElapsedSeconds(0);
      return;
    }
    const updateDuration = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - (callRef.current?.startedAt || Date.now())) / 1000)));
    updateDuration();
    const timerId = window.setInterval(updateDuration, 1000);
    return () => window.clearInterval(timerId);
  }, [callState?.phase, callState?.startedAt, callState]);

  useEffect(() => {
    if (!callState || callState.phase !== 'outgoing' || !callState.offer || callState.startedAt || callState.accepted || callState.terminalStatus) return;
    const callId = callState.callId;
    const timerId = window.setTimeout(() => {
      const activeCall = callRef.current;
      if (activeCall?.callId !== callId || activeCall.phase !== 'outgoing' || activeCall.startedAt || activeCall.accepted || activeCall.terminalStatus) return;
      showTerminalStatus(callId, 'no-answer');
    }, 30_000);
    return () => window.clearTimeout(timerId);
  }, [callState?.callId, callState?.phase, callState?.offer, callState?.startedAt, callState?.accepted, callState?.terminalStatus, showTerminalStatus]);

  useEffect(() => {
    const stream = callState?.localStream || null;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      if (stream) void localVideoRef.current.play().catch(() => undefined);
    }
  }, [callState?.localStream, callState?.remoteStream, callState?.phase, callState?.cameraOff]);

  useEffect(() => {
    const stream = callState && !callState.terminalStatus ? callState.remoteStream : null;
    if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== stream) {
      remoteAudioRef.current.srcObject = stream;
      if (stream) void remoteAudioRef.current.play().catch(() => undefined);
    }
    if (showActiveVideo && remoteVideoRef.current && remoteVideoRef.current.srcObject !== stream) {
      remoteVideoRef.current.srcObject = stream;
      if (stream) void remoteVideoRef.current.play().catch(() => undefined);
    }
  }, [callState?.phase, callState?.remoteStream, showActiveVideo]);

  useEffect(() => {
    const readContactFromEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ contact?: unknown }>).detail;
      const nextContact = detail?.contact;
      if (!isRecord(nextContact) || typeof nextContact.id !== 'string') return;
      externalContactRef.current = nextContact as unknown as Profile;
      contactRef.current = externalContactRef.current;
    };
    const handleOpenPicker = (event: Event) => {
      readContactFromEvent(event);
      if (!contactRef.current) {
        toast.info('افتح محادثة مع الشخص الذي تريد الاتصال به أولاً.');
        return;
      }
      if (callRef.current) {
        toast.info('لديك مكالمة جارية بالفعل.');
        return;
      }
      setPickerOpen(true);
    };
    const handleStartCall = (event: Event) => {
      readContactFromEvent(event);
      const mode = (event as CustomEvent<{ mode?: unknown }>).detail?.mode;
      if (mode === 'audio' || mode === 'video') void startCall(mode);
    };
    const handleOpenIncomingCall = (event: Event) => {
      const detail = (event as CustomEvent<{ callerId?: unknown; callId?: unknown }>).detail;
      const callId = typeof detail?.callId === 'string' ? detail.callId : undefined;
      const activeCall = callRef.current;
      const matchesActiveIncoming = Boolean(activeCall && activeCall.phase === 'incoming'
        && (!callId || activeCall.callId === callId)
        && (typeof detail?.callerId !== 'string' || activeCall.peer.id === detail.callerId));
      if (matchesActiveIncoming) {
        setIsMinimized(false);
        setMinimizedPosition(null);
        return;
      }
      // فتح الإشعار ليس قبولاً: تُقرأ المكالمة من الخادم وتُعرض واجهتها فقط.
      void recoverActiveCall(callId).then(found => {
        if (found) {
          setIsMinimized(false);
          setMinimizedPosition(null);
          return;
        }
        toast.info('انتهت المكالمة الواردة أو لم تعد متاحة.');
      });
    };
    window.addEventListener(OPEN_CALL_PICKER_EVENT, handleOpenPicker);
    window.addEventListener(START_CALL_EVENT, handleStartCall);
    window.addEventListener(OPEN_INCOMING_CALL_EVENT, handleOpenIncomingCall);
    return () => {
      window.removeEventListener(OPEN_CALL_PICKER_EVENT, handleOpenPicker);
      window.removeEventListener(START_CALL_EVENT, handleStartCall);
      window.removeEventListener(OPEN_INCOMING_CALL_EVENT, handleOpenIncomingCall);
    };
  }, [recoverActiveCall, startCall]);

  // استكمال القبول الذي طُلب من واجهة النظام (CallKit/إشعار Android) بعد عرض
  // الجلسة المستعادة من الخادم: الضغط على «قبول» في النظام يعني قبولاً فعلياً.
  useEffect(() => {
    const pending = pendingAutoAcceptRef.current;
    if (!pending || !callState || callState.phase !== 'incoming' || !callState.offer
      || callState.accepting || callState.dismissing || callState.terminalStatus) return;
    if (pending !== '*' && callState.callId !== pending) return;
    pendingAutoAcceptRef.current = null;
    setNativeHiddenCallId(null);
    void acceptCall();
  }, [acceptCall, callState]);

  // الجسر الأصلي: إجراءات واجهة النظام (قبول/رفض/فتح)، رمز PushKit، ومزامنة
  // جلسة المصادقة كي تستطيع الأصلية إنهاء/رفض المكالمة على الخادم بلا React.
  useEffect(() => {
    if (!currentUserId) return undefined;
    const platform = getNativePlatform();
    if (!platform) return undefined;
    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    const applyNativeAction = (action: NativeCallAction | null) => {
      if (!action || disposed) return;
      const dedupeKey = [action.action || '', action.callId || '', action.callerId || '', action.url || ''].join('|');
      if (dedupeKey !== '|||') {
        if (handledNativeActionsRef.current.has(dedupeKey)) return;
        handledNativeActionsRef.current.add(dedupeKey);
        if (handledNativeActionsRef.current.size > 200) {
          const oldest = handledNativeActionsRef.current.values().next().value;
          if (oldest) handledNativeActionsRef.current.delete(oldest);
        }
      }
      if (action.url) {
        window.dispatchEvent(new CustomEvent('aani:native-notification-click', { detail: { url: action.url } }));
      }
      const callId = action.callId;
      const active = callRef.current;
      if (action.action === 'accept') {
        if (active && active.phase === 'incoming' && (!callId || active.callId === callId)) {
          setNativeHiddenCallId(null);
          void acceptCall();
          return;
        }
        pendingAutoAcceptRef.current = callId || '*';
        window.dispatchEvent(new CustomEvent(OPEN_INCOMING_CALL_EVENT, {
          detail: { callerId: action.callerId, callId },
        }));
        return;
      }
      if (action.action === 'decline') {
        if (active && active.phase === 'incoming' && (!callId || active.callId === callId)) {
          rejectOrEndCall('declined');
          return;
        }
        if (callId) {
          void supabase.rpc('aani_decline_call_session', { p_call_id: callId })
            .then(() => undefined, () => undefined);
        }
        return;
      }
      if (action.action === 'end') {
        if (active && (!callId || active.callId === callId)) {
          if (active.phase === 'active' || active.accepted) showTerminalStatus(active.callId, 'ended', false);
          else finishCall('ended', false);
          return;
        }
        if (callId) {
          void supabase.rpc('aani_end_call_session', { p_call_id: callId, p_reason: 'ended' })
            .then(() => undefined, () => undefined);
        }
        return;
      }
      if (callId || action.callerId) {
        window.dispatchEvent(new CustomEvent(OPEN_INCOMING_CALL_EVENT, {
          detail: { callerId: action.callerId, callId },
        }));
      }
    };

    const syncAuth = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (disposed) return;
        await syncNativeAuthSession(data.session?.access_token ?? null, supabaseUrl, supabasePublicKey);
      } catch {
        /* لا يمنع التطبيق */
      }
    };
    void syncAuth();
    const authSubscription = supabase.auth.onAuthStateChange((_event, session) => {
      void syncNativeAuthSession(session?.access_token ?? null, supabaseUrl, supabasePublicKey);
    });

    const registerVoip = async (token: string | null) => {
      if (platform !== 'ios' || !token) return;
      await registerVoipTokenForNative(currentUserId, token, 'ios').catch(() => undefined);
    };
    if (platform === 'ios') {
      void readNativeVoipToken().then(token => registerVoip(token));
      void addNativeCallListener('voipToken', value => {
        const token = typeof value.token === 'string' ? value.token : '';
        if (token) void registerVoip(token);
      }).then(handle => { if (handle && !disposed) handles.push(handle); });
    }
    const consume = () => {
      void consumeNativeCallAction().then(action => {
        if (action && !disposed) applyNativeAction(action);
      });
    };
    void addNativeCallListener('callAction', () => {
      // الحدث إشعار وصول فقط؛ التسليم الفعلي عبر consume وحده فلا يتكرر.
      consume();
    }).then(handle => { if (handle && !disposed) handles.push(handle); });
    void addNativeCallListener('incomingCallPresented', value => {
      const callId = typeof value.callId === 'string' ? value.callId : '';
      if (!callId) return;
      nativePresentedCallIdRef.current = callId;
      const active = callRef.current;
      if (active && active.callId === callId && active.phase === 'incoming' && !active.terminalStatus) {
        setNativeHiddenCallId(callId);
      }
    }).then(handle => { if (handle && !disposed) handles.push(handle); });

    consume();
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') consume();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('aani:native-call-refresh', consume);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('aani:native-call-refresh', consume);
      handles.forEach(handle => { void handle.remove().catch(() => undefined); });
      authSubscription.data.subscription.unsubscribe();
    };
  }, [acceptCall, currentUserId, finishCall, rejectOrEndCall, showTerminalStatus]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pickerOpen) setPickerOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [pickerOpen]);

  useEffect(() => () => {
    stopRingtone();
    void releaseAudioRoute();
    if (videoUiTimeoutRef.current !== null) window.clearTimeout(videoUiTimeoutRef.current);
    videoUiTimeoutRef.current = null;
    if (dismissTimerRef.current !== null) window.clearTimeout(dismissTimerRef.current);
    const activeCall = callRef.current;
    if (activeCall && !activeCall.dismissing && !activeCall.terminalStatus) {
      void sendSignal({ type: 'hangup', callId: activeCall.callId, to: activeCall.peer.id, reason: 'ended' })
        .catch(() => undefined);
    }
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    videoSenderRef.current = null;
    remoteStreamRef.current = null;
    localStreamRef.current?.getTracks().forEach(track => track.stop());
    localStreamRef.current = null;
  }, [releaseAudioRoute, sendSignal, stopRingtone]);

  const handleLocalPipPointerDown = useCallback((event: ReactPointerEvent<HTMLVideoElement>) => {
    event.stopPropagation();
    const video = event.currentTarget;
    const parent = video.parentElement;
    if (!parent) return;
    const rect = video.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    video.setPointerCapture(event.pointerId);
    localPipDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: localPipPosition?.left ?? rect.left - parentRect.left,
      startTop: localPipPosition?.top ?? rect.top - parentRect.top,
      moved: false,
    };
  }, [localPipPosition]);

  const handleLocalPipPointerMove = useCallback((event: ReactPointerEvent<HTMLVideoElement>) => {
    event.stopPropagation();
    const drag = localPipDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const video = event.currentTarget;
    const parent = video.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const rect = video.getBoundingClientRect();
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3)) {
      drag.moved = true;
      setIsLocalPipDragging(true);
    }
    if (!drag.moved) return;
    setLocalPipPosition({
      left: Math.max(0, Math.min(parentRect.width - rect.width, drag.startLeft + deltaX)),
      top: Math.max(0, Math.min(parentRect.height - rect.height, drag.startTop + deltaY)),
    });
  }, []);

  const handleLocalPipPointerUp = useCallback((event: ReactPointerEvent<HTMLVideoElement>) => {
    event.stopPropagation();
    const drag = localPipDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    localPipDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved) {
      setIsLocalPipDragging(false);
      previousPipTapRef.current = null;
      return;
    }
    const previousTap = previousPipTapRef.current;
    const isDoubleTap = previousTap && Date.now() - previousTap.at < 360
      && Math.abs(previousTap.x - event.clientX) < 24
      && Math.abs(previousTap.y - event.clientY) < 24;
    if (isDoubleTap) {
      const nextExpanded = !localPipExpanded;
      const parentRect = event.currentTarget.parentElement?.getBoundingClientRect();
      const nextWidth = nextExpanded ? Math.min(window.innerWidth * 0.48, 190) : Math.min(window.innerWidth * 0.3, 126);
      const nextHeight = nextWidth * 4 / 3;
      if (parentRect) {
        setLocalPipPosition(position => position ? {
          left: Math.max(0, Math.min(parentRect.width - nextWidth, position.left)),
          top: Math.max(0, Math.min(parentRect.height - nextHeight, position.top)),
        } : null);
      }
      setLocalPipExpanded(nextExpanded);
      previousPipTapRef.current = null;
    } else {
      previousPipTapRef.current = { at: Date.now(), x: event.clientX, y: event.clientY };
    }
  }, [localPipExpanded]);

  const handleMinimizedPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!isMinimized || (event.target as HTMLElement).closest('button,.aani-call-local-video')) return;
    const overlay = event.currentTarget;
    const parent = overlay.parentElement;
    if (!parent) return;
    const rect = overlay.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    overlay.setPointerCapture(event.pointerId);
    minimizedDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: minimizedPosition?.left ?? rect.left - parentRect.left,
      startTop: minimizedPosition?.top ?? rect.top - parentRect.top,
      moved: false,
    };
  }, [isMinimized, minimizedPosition]);

  const handleMinimizedPointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = minimizedDragRef.current;
    if (!isMinimized || !drag || drag.pointerId !== event.pointerId) return;
    const parent = event.currentTarget.parentElement;
    if (!parent) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4)) {
      drag.moved = true;
      setIsMinimizedDragging(true);
    }
    if (!drag.moved) return;
    setMinimizedPosition({
      left: Math.max(0, Math.min(parentRect.width - rect.width, drag.startLeft + deltaX)),
      top: Math.max(0, Math.min(parentRect.height - rect.height, drag.startTop + deltaY)),
    });
  }, [isMinimized]);

  const handleMinimizedPointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = minimizedDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    minimizedDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved) {
      setIsMinimizedDragging(false);
      skipMinimizedClickRef.current = true;
      window.setTimeout(() => { skipMinimizedClickRef.current = false; }, 0);
    }
  }, []);

  const closePicker = () => setPickerOpen(false);
  const sheetDragStartYRef = useRef<number | null>(null);
  const activeDuration = formatCallDuration(callState?.terminalStatus === 'ended'
    ? callState.finalDurationSeconds || 0
    : elapsedSeconds);
  const hideForNativeCall = Boolean(
    callState
    && nativeHiddenCallId === callState.callId
    && callState.phase === 'incoming'
    && !callState.accepting
    && !callState.terminalStatus,
  );
  const showUi = pickerOpen || Boolean(callState);

  if (!showUi || typeof document === 'undefined') return null;
  if (hideForNativeCall && !pickerOpen) return null;

  return createPortal(
    <>
      <style>{CALL_STYLES}</style>
      {pickerOpen && !callState && (
        <div className="aani-call-layer" dir="rtl">
          <div className="aani-call-backdrop" role="presentation" onClick={closePicker} />
          <div className="aani-call-sheet-wrap">
            <section
              className="aani-call-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="aani-call-sheet-title"
              onClick={event => event.stopPropagation()}
            >
              <div
                className="aani-call-sheet-handle"
                role="presentation"
                onPointerDown={event => {
                  sheetDragStartYRef.current = event.clientY;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={event => {
                  const startY = sheetDragStartYRef.current;
                  sheetDragStartYRef.current = null;
                  if (startY !== null && event.clientY - startY > 55) closePicker();
                }}
                onPointerCancel={() => { sheetDragStartYRef.current = null; }}
              />
              <button type="button" className="aani-call-sheet-close" aria-label="إغلاق" onClick={closePicker}><X size={18} /></button>
              <h2 id="aani-call-sheet-title" className="aani-call-sheet-title">بدء مكالمة</h2>
              <div className="aani-call-options">
                <button type="button" className="aani-call-option" onClick={() => void startCall('audio')}>
                  <span className="aani-call-option-icon"><Phone size={21} /></span>
                  <span>اتصال صوتي</span>
                </button>
                <button type="button" className="aani-call-option" onClick={() => void startCall('video')}>
                  <span className="aani-call-option-icon"><Video size={21} /></span>
                  <span>اتصال فيديو</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
      {callState && (
        <div className={`aani-call-layer${callState.phase === 'outgoing' ? ' aani-call-layer-outgoing' : ''}${callState.phase === 'incoming' ? ' aani-call-layer-incoming' : ''}${showActiveVideo ? ' aani-call-overlay-video' : ''}${isMinimized ? ' aani-call-layer-minimized' : ''}`} dir="rtl">
          <section
            className={`aani-call-overlay${callState.phase === 'outgoing' ? ' aani-call-overlay-outgoing' : ''}${callState.phase === 'incoming' ? ' aani-call-overlay-incoming' : ''}${callState.phase === 'active' && !showActiveVideo ? ' aani-call-overlay-active-audio' : ''}${callState.dismissing ? ' aani-call-overlay-dismissing' : ''}${callState.dismissing && callState.terminalStatus ? ' aani-call-overlay-terminal-dismissing' : ''}${callState.dismissing && callState.terminalStatus === 'ended' ? ' aani-call-overlay-ended-dismissing' : ''}${showActiveVideo ? ' aani-call-overlay-video' : ''}${isMinimized ? ' aani-call-overlay-minimized' : ''}${showActiveVideo && !videoControlsVisible && !isMinimized ? ' aani-call-ui-hidden' : ''}${isMinimizedDragging ? ' is-dragging' : ''}`}
            style={isMinimized && minimizedPosition ? { left: minimizedPosition.left, top: minimizedPosition.top, right: 'auto', bottom: 'auto' } : undefined}
            role={isMinimized ? 'button' : 'dialog'}
            tabIndex={isMinimized ? 0 : undefined}
            aria-modal={isMinimized ? undefined : true}
            aria-label={callState.mode === 'video' ? 'مكالمة فيديو' : 'مكالمة صوتية'}
            onClick={event => {
              if (isMinimized) {
                if (skipMinimizedClickRef.current) {
                  skipMinimizedClickRef.current = false;
                  return;
                }
                setLocalPipPosition(null);
                setIsMinimized(false);
                return;
              }
              if (showActiveVideo) {
                if ((event.target as HTMLElement).closest('button')) revealVideoControls();
                else toggleVideoControls();
              }
            }}
            onPointerDown={event => {
              if (isMinimized) {
                handleMinimizedPointerDown(event);
              } else if (showActiveVideo && (event.target as HTMLElement).closest('button')) {
                revealVideoControls();
              }
            }}
            onPointerMove={event => {
              if (isMinimized) handleMinimizedPointerMove(event);
              else if (showActiveVideo && event.pointerType === 'mouse') revealVideoControls();
            }}
            onPointerUp={event => { if (isMinimized) handleMinimizedPointerUp(event); }}
            onPointerCancel={() => { minimizedDragRef.current = null; setIsMinimizedDragging(false); }}
            onKeyDown={event => {
              if (isMinimized && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                setLocalPipPosition(null);
                setIsMinimized(false);
              }
            }}
          >
            <audio id="remoteAudio" ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />
            {!isMinimized && callState.phase === 'active' && !callState.terminalStatus && !callState.dismissing && (
              <button
                type="button"
                className="aani-call-minimize"
                aria-label="تصغير المكالمة"
                onClick={event => {
                  event.stopPropagation();
                  setLocalPipPosition(null);
                  setIsMinimized(true);
                }}
              >
                <ChevronDown size={21} />
              </button>
            )}
            {showActiveVideo && (
              <>
                <video ref={remoteVideoRef} className="aani-call-remote-video" muted autoPlay playsInline aria-label="فيديو الطرف الآخر" />
                <div className="aani-call-video-shade" />
                {callState.localStream && !callState.cameraOff && (
                  <video
                    ref={localVideoRef}
                    className={`aani-call-local-video${isLocalPipDragging ? ' is-dragging' : ''}`}
                    style={{
                      ...(localPipPosition ? { left: localPipPosition.left, top: localPipPosition.top, right: 'auto', bottom: 'auto' } : {}),
                      width: localPipExpanded && !isMinimized ? 'min(48vw,190px)' : undefined,
                    }}
                    muted
                    autoPlay
                    playsInline
                    aria-label="الفيديو المحلي، اسحب لتحريكه واضغط مرتين لتغيير الحجم"
                    onPointerDown={handleLocalPipPointerDown}
                    onPointerMove={handleLocalPipPointerMove}
                    onPointerUp={handleLocalPipPointerUp}
                    onPointerCancel={event => { event.stopPropagation(); localPipDragRef.current = null; setIsLocalPipDragging(false); }}
                    onClick={event => event.stopPropagation()}
                  />
                )}

              </>
            )}
            {!(showActiveVideo) && (
              <>
                {callState.phase === 'outgoing' || callState.phase === 'incoming' ? (
                  <div className={callState.phase === 'outgoing' ? 'aani-call-outgoing-content' : 'aani-call-incoming-content'}>
                    <div className={`aani-call-outgoing-avatar-wrap${callState.terminalStatus === 'declined' ? ' is-red-glow' : ''}`}>
                      <CallAvatar peer={callState.peer} className={`aani-call-avatar-outgoing${callState.phase === 'incoming' ? ' aani-call-avatar-incoming' : ''}${callState.terminalStatus === 'declined' ? ' is-declined' : ''}`} />
                    </div>
                    <div className={`aani-call-person${callState.phase === 'outgoing' ? ' aani-call-person-outgoing' : ' aani-call-person-incoming'}`}>
                      <h2 className={`aani-call-name${callState.phase === 'outgoing' ? ' aani-call-name-outgoing' : ' aani-call-name-incoming'}`} style={{ maxWidth: '100%' }}>
                        <span
                          className={`${callState.peer.verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                          data-name-row="true"
                        >
                          <FitSingleLineName
                            text={callState.peer.name}
                            className={`min-w-0 max-w-full${callState.peer.verified === true ? ' user-identity-name' : ''}`}
                            keepBadgeInline={callState.peer.verified === true}
                          >
                            {callState.peer.name}
                          </FitSingleLineName>
                          {callState.peer.verified === true ? (
                            <span className="user-identity-badge">
                              <VerifiedBadge />
                            </span>
                          ) : null}
                        </span>
                      </h2>
                      <p className={`aani-call-status ${callState.phase === 'outgoing' ? 'aani-call-status-outgoing' : 'aani-call-status-incoming'}${callState.terminalStatus ? ` aani-call-status-terminal aani-call-status-terminal-${callState.terminalStatus}` : ''}${!callState.terminalStatus && (callState.accepting || (callState.phase === 'outgoing' && !callState.ringing)) ? ' aani-call-status-connecting' : ''}`}>
                        {callState.terminalStatus === 'ended' ? 'تم إنهاء المكالمة'
                          : callState.terminalStatus === 'declined' ? 'تم رفض المكالمة'
                            : callState.terminalStatus === 'no-answer' ? 'لا يوجد رد...'
                              : callState.terminalStatus === 'busy' ? 'خط مشغول...'
                                : callState.phase === 'outgoing'
                                  ? callState.ringing ? 'يرن...' : 'جاري الاتصال...'
                                  : callState.accepting
                                    ? 'جاري التوصيل'
                                    : `مكالمة ${callState.mode === 'video' ? 'فيديو' : 'صوتية'} واردة`}
                        {!callState.terminalStatus && callState.phase === 'incoming' && <span className="aani-call-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>}
                      </p>
                      {callState.terminalStatus === 'ended' && <span className="aani-call-duration visible" aria-label={`مدة المكالمة ${activeDuration}`}>مدة المكالمة {activeDuration}</span>}
                    </div>
                  </div>
                ) : (
                  <>
                    <CallAvatar peer={callState.peer} className="aani-call-avatar-active" />
                    <div className="aani-call-person">
                      {callState.mode === 'audio' && (
                        <h2 className="aani-call-name" style={{ maxWidth: '100%' }}>
                          <span
                            className={`${callState.peer.verified === true ? 'user-identity-name-row-badge-inline' : ''} user-identity-name-row min-w-0`}
                            data-name-row="true"
                          >
                            <FitSingleLineName
                              text={callState.peer.name}
                              className={`min-w-0 max-w-full${callState.peer.verified === true ? ' user-identity-name' : ''}`}
                              keepBadgeInline={callState.peer.verified === true}
                            >
                              {callState.peer.name}
                            </FitSingleLineName>
                            {callState.peer.verified === true ? (
                              <span className="user-identity-badge">
                                <VerifiedBadge />
                              </span>
                            ) : null}
                          </span>
                        </h2>
                      )}
                      <p className={`aani-call-status${callState.terminalStatus === 'ended' ? ' aani-call-status-ended' : ''}`}>
                        {callState.terminalStatus === 'ended' ? 'تم إنهاء المكالمة' : 'المكالمة متصلة'}
                      </p>
                      {callState.mode === 'audio' && (callState.terminalStatus === 'ended'
                        ? <span className="aani-call-duration visible" aria-label={`مدة المكالمة ${activeDuration}`}>مدة المكالمة {activeDuration}</span>
                        : <span className="aani-call-timer aani-call-timer-active" aria-label={`مدة المكالمة ${activeDuration}`}>{activeDuration}</span>)}
                    </div>
                    {callState.terminalStatus !== 'ended' && callState.mode === 'audio' && callState.localStream && !callState.cameraOff && (
                      <video ref={localVideoRef} className="aani-call-local-video aani-call-local-video-audio" muted autoPlay playsInline aria-label="الفيديو المحلي" />
                    )}
                  </>
                )}

              </>
            )}
            {callState.phase !== 'incoming' && callState.mode === 'video' && callState.phase !== 'active' && callState.localStream && (
              <video ref={localVideoRef} className="aani-call-local-video" muted autoPlay playsInline aria-label="الفيديو المحلي" />
            )}
            <div className={`aani-call-controls${callState.phase === 'outgoing' ? ' aani-call-controls-outgoing' : ''}${callState.phase === 'active' ? ' aani-call-controls-active' : ''}${callState.phase === 'incoming' ? ` aani-call-controls-incoming${callState.accepting ? ' is-accepting' : ''}${callState.dismissing ? ' is-dismissing' : ''}` : ''}${callState.terminalStatus ? ' aani-call-controls-fading' : ''}`}>
              {callState.phase === 'incoming' ? (
                <>
                  <button type="button" className="aani-call-control aani-call-control-incoming is-reject" aria-label="رفض المكالمة" disabled={callState.accepting || callState.dismissing} onClick={() => rejectOrEndCall('declined')}><Phone size={28} /></button>
                  <button type="button" className="aani-call-control aani-call-control-incoming is-accept" aria-label="قبول المكالمة" aria-busy={callState.accepting} disabled={callState.accepting || callState.dismissing} onClick={() => void acceptCall()}><Phone size={28} /></button>
                </>
              ) : callState.phase === 'outgoing' ? (
                <>
                  <button type="button" className={`aani-call-control aani-call-control-outgoing${callState.muted ? ' is-muted' : ''}`} aria-label={callState.muted ? 'إلغاء كتم الصوت' : 'كتم الصوت'} aria-pressed={callState.muted} onClick={toggleMute}><Mic size={25} /></button>
                  <button type="button" className="aani-call-control aani-call-control-outgoing is-end" aria-label="إلغاء الاتصال" onClick={() => rejectOrEndCall('ended')}><Phone size={28} /></button>
                </>
              ) : (
                <>
                  <button type="button" className={`aani-call-control${callState.muted ? ' is-active is-muted' : ''}`} aria-label={callState.muted ? 'إلغاء كتم الصوت' : 'كتم الصوت'} aria-pressed={callState.muted} onClick={toggleMute} disabled={!callState.localStream || callState.dismissing}>{callState.muted ? <MicOff size={22} /> : <Mic size={22} />}</button>
                  <button type="button" className={`aani-call-control${callState.cameraOff ? ' is-active' : ''}`} aria-label={callState.cameraOff ? 'تشغيل الكاميرا' : 'إيقاف الكاميرا'} aria-pressed={!callState.cameraOff} onClick={() => void toggleCamera()} disabled={!callState.localStream || callState.dismissing}>{callState.cameraOff ? <VideoOff size={22} /> : <Camera size={22} />}</button>
                  {!callState.cameraOff && <button type="button" className="aani-call-control" aria-label={cameraFacingModeRef.current === 'user' ? 'التبديل إلى الكاميرا الخلفية' : 'التبديل إلى الكاميرا الأمامية'} onClick={() => void flipCamera()} disabled={!callState.localStream || callState.dismissing}><RefreshCw size={22} /></button>}
                  <button type="button" className={`aani-call-control${!callState.speakerOn ? ' is-active' : ''}`} aria-label={callState.speakerOn ? 'إيقاف مكبر الصوت' : 'تشغيل مكبر الصوت'} aria-pressed={callState.speakerOn} onClick={toggleSpeaker} disabled={callState.dismissing}>{callState.speakerOn ? <Volume2 size={22} /> : <VolumeX size={22} />}</button>
                  <button type="button" className="aani-call-control is-end" aria-label="إنهاء المكالمة" disabled={callState.dismissing} onClick={() => rejectOrEndCall('ended')}><PhoneOff size={24} /></button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </>,
    document.body,
  );
}
