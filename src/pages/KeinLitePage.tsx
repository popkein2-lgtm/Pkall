import { useEffect, useState } from 'react';
import {
  ArrowBendUpLeft,
  ArrowLeft,
  Bell,
  ChatCircleDots,
  Check,
  CornersOut,
  Crown,
  FilmReel,
  GearSix,
  GlobeHemisphereWest,
  Heart,
  Image,
  Info,
  Lock,
  MagnifyingGlass,
  NotePencil,
  PaperPlaneTilt,
  Phone,
  Plus,
  Trash,
  UserCheck,
  UserPlus,
  UsersThree,
  VideoCamera,
  X,
} from '@phosphor-icons/react';
import { I18N } from '../data/i18n.ts';
import { COUNTRIES } from '../data/seedData.ts';
import { PkBrandLogo } from '../components/PkAiLogo.tsx';
import { UserNameWithBadge, VerifiedBadge } from '../components/VerifiedBadge.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { CallOverlay, type ActiveCallSession } from '../components/CallOverlay.tsx';
import { CallPermissionNotice } from '../components/CallPermissionNotice.tsx';
import { VoiceNotePlayer, VoiceNoteRecorder } from '../components/VoiceNoteRecorder.tsx';
import { hasActiveCallPermission, saveCallPermission } from '../utils/callPermissions.ts';
import { formatLocalPrice } from '../utils/billing.ts';
import { resolveTranslatorAvatar } from '../utils/translatorAvatars.ts';
import { apiFetch } from '../lib/api.ts';
import { subscribeIncomingCallSignals } from '../lib/firestoreCalls.ts';
import type {
  CallKind,
  CallSignalPayload,
  ChatMessage,
  LanguageCode,
  MediaItem,
  MessageReplyRef,
  PageId,
  PublicGroup,
  PublicRuntimeConfig,
  UserProfile,
} from '../types/pkall.ts';

interface DirectoryUser extends UserProfile {
  callUid?: string;
  friendStatus: 'none' | 'pending' | 'accepted' | 'declined';
  requestDirection: 'outgoing' | 'incoming' | null;
  requestId: string | null;
  unreadCount: number;
}

interface IncomingRequest {
  id: string;
  fromUser: UserProfile;
  createdAt: number;
}

interface KeinLitePageProps {
  user: UserProfile;
  media: MediaItem[];
  lang: LanguageCode;
  runtimeConfig: PublicRuntimeConfig | null;
  pendingShareMedia?: MediaItem | null;
  onClearPendingShare?: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onSelectLanguage: (lang: LanguageCode) => void;
  onToggleFollow: (targetUserId: string) => Promise<void>;
  onOpenPremium: () => void;
  onUnreadTotalChange: (count: number) => void;
  onOpenWatchMedia?: (item: MediaItem) => void;
  onNavigate: (page: PageId) => void;
}

const CYBER_GREEN_CHAT_THEME = {
  bgClass: 'bg-gradient-to-b from-[#062412] via-[#04170C] to-[#050806]',
  bubbleSelf: 'bg-[#00FF66] text-[#050806]',
};

const REACTION_EMOJIS = ['❤️', '🔥', '😂'] as const;

export function KeinLitePage({
  user,
  media,
  lang,
  runtimeConfig,
  pendingShareMedia,
  onClearPendingShare,
  onUserUpdated,
  onSelectLanguage,
  onToggleFollow,
  onOpenPremium,
  onUnreadTotalChange,
  onOpenWatchMedia,
  onNavigate,
}: KeinLitePageProps) {
  const dict = I18N[lang];
  const [activeTab, setActiveTab] = useState<
    'find' | 'friends' | 'groups' | 'requests' | 'settings'
  >('find');
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<IncomingRequest[]>([]);
  const [publicGroups, setPublicGroups] = useState<PublicGroup[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Private DM & Call / Reply / Info Drawer state
  const [activeChatFriend, setActiveChatFriend] = useState<DirectoryUser | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draftText, setDraftText] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentType, setAttachmentType] = useState<'image' | 'video' | 'audio'>('image');
  const [replyTo, setReplyTo] = useState<MessageReplyRef | null>(null);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [dmRecordingVoice, setDmRecordingVoice] = useState(false);

  // Public Group Chat state
  const [activeGroup, setActiveGroup] = useState<PublicGroup | null>(null);
  const [groupDraft, setGroupDraft] = useState('');
  const [groupRecordingVoice, setGroupRecordingVoice] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupIcon, setNewGroupIcon] = useState('🎬');
  const [showAddMember, setShowAddMember] = useState(false);

  // Movie Picker inside chat
  const [showMoviePicker, setShowMoviePicker] = useState(false);
  const [selectedShareMovie, setSelectedShareMovie] = useState<MediaItem | null>(
    pendingShareMedia || null
  );

  // Instagram-style Note Editor
  const [editingNote, setEditingNote] = useState(false);
  const [noteInput, setNoteInput] = useState(user.note || '');
  const [savingNote, setSavingNote] = useState(false);

  // Profile & Security Settings state (username only — never display email)
  const [editUsername, setEditUsername] = useState(user.username);
  const [editBio, setEditBio] = useState(user.bio || '');
  const [editAvatar, setEditAvatar] = useState(user.avatarUrl);
  const [callPermissionBlocked, setCallPermissionBlocked] = useState<{
    kind: CallKind;
    target:
      | { type: 'dm'; friend: DirectoryUser }
      | { type: 'group'; group: PublicGroup };
  } | null>(null);
  const [editCountry, setEditCountry] = useState(user.countryCode);
  const [settingsFeedback, setSettingsFeedback] = useState('');
  const [settingsError, setSettingsError] = useState('');

  const [pwdCurrentPassword, setPwdCurrentPassword] = useState('');
  const [pwdNewPassword, setPwdNewPassword] = useState('');
  const [pwdConfirmPassword, setPwdConfirmPassword] = useState('');
  const [pwdFeedback, setPwdFeedback] = useState('');
  const [pwdError, setPwdError] = useState('');

  const [statModalKind, setStatModalKind] = useState<
    'friends' | 'followers' | 'following' | 'watchlist' | null
  >(null);

  useEffect(() => {
    if (pendingShareMedia) {
      setSelectedShareMovie(pendingShareMedia);
    }
  }, [pendingShareMedia]);

  const loadFriendsAndGroups = async () => {
    try {
      const [friendsRes, groupsRes] = await Promise.all([
        apiFetch<{
          directory: DirectoryUser[];
          incomingRequests: IncomingRequest[];
        }>('/api/friends'),
        apiFetch<{ groups: PublicGroup[] }>('/api/groups'),
      ]);
      setDirectory(friendsRes.directory);
      setIncomingRequests(friendsRes.incomingRequests);
      setPublicGroups(groupsRes.groups);
      setActiveChatFriend((prev) =>
        prev ? friendsRes.directory.find((u) => u.id === prev.id) || prev : null
      );
      setActiveGroup((prev) =>
        prev ? groupsRes.groups.find((g) => g.id === prev.id) || prev : null
      );
      const totalUnread = friendsRes.directory.reduce(
        (acc, item) => acc + (item.unreadCount || 0),
        0
      );
      onUnreadTotalChange(totalUnread);
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    void loadFriendsAndGroups();
    const poll = window.setInterval(() => {
      void loadFriendsAndGroups();
    }, 6000);
    return () => window.clearInterval(poll);
  }, []);

  // Listen for incoming WebRTC calls (real-time Firestore + server poll fallback) whenever idle
  useEffect(() => {
    if (activeCall) return;
    const unsubscribeFsCalls = subscribeIncomingCallSignals((signals) => {
      const offerSig = signals.find((sig) => sig.type === 'offer' && sig.fromUserId !== user.id);
      if (offerSig) {
        setActiveCall({
          callId: offerSig.callId,
          callKind: offerSig.callKind,
          direction: 'incoming',
          peerId: offerSig.fromUserId,
          peerCallUid: offerSig.fromCallUid,
          peerName: offerSig.fromName,
          peerAvatar: offerSig.fromAvatar || '',
          groupId: offerSig.groupId,
          groupName: offerSig.groupName,
          initialOffer: offerSig.sdp,
        });
      }
    });
    const pollCalls = window.setInterval(async () => {
      try {
        const res = await apiFetch<{ signals: CallSignalPayload[] }>('/api/calls/poll');
        const offerSig = res.signals.find((sig) => sig.type === 'offer' && sig.fromUserId !== user.id);
        if (offerSig) {
          setActiveCall({
            callId: offerSig.callId,
            callKind: offerSig.callKind,
            direction: 'incoming',
            peerId: offerSig.fromUserId,
            peerName: offerSig.fromName,
            peerAvatar: offerSig.fromAvatar || '',
            groupId: offerSig.groupId,
            groupName: offerSig.groupName,
            initialOffer: offerSig.sdp,
          });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2500);
    return () => {
      unsubscribeFsCalls();
      window.clearInterval(pollCalls);
    };
  }, [activeCall, user.id]);

  // Keep active private DM thread synced for live messages & voice notes
  useEffect(() => {
    if (!activeChatFriend || activeChatFriend.friendStatus !== 'accepted') return;
    const syncTimer = window.setInterval(async () => {
      try {
        const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/chat/${activeChatFriend.id}`);
        setMessages(res.messages);
      } catch {
        // Ignore transient poll errors
      }
    }, 4500);
    return () => window.clearInterval(syncTimer);
  }, [activeChatFriend?.id, activeChatFriend?.friendStatus]);

  const acquireStreamIfNeeded = async (
    kind: CallKind,
    target:
      | { type: 'dm'; friend: DirectoryUser }
      | { type: 'group'; group: PublicGroup }
  ): Promise<{ ok: true; stream?: MediaStream } | { ok: false }> => {
    setCallPermissionBlocked(null);
    const alreadyAllowed = await hasActiveCallPermission(user.id, kind);
    if (alreadyAllowed) {
      return { ok: true };
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCallPermissionBlocked({ kind, target });
      return { ok: false };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === 'video' ? { video: true, audio: true } : { audio: true }
      );
      saveCallPermission(user.id, kind, true);
      return { ok: true, stream };
    } catch {
      if (kind === 'video') {
        try {
          const audioFallback = await navigator.mediaDevices.getUserMedia({ audio: true });
          saveCallPermission(user.id, 'audio', true);
          return { ok: true, stream: audioFallback };
        } catch {
          // Fall through to permission notice below
        }
      }
      saveCallPermission(user.id, kind, false);
      setCallPermissionBlocked({ kind, target });
      return { ok: false };
    }
  };

  const startPrivateCall = async (kind: CallKind, friend: DirectoryUser) => {
    const result = await acquireStreamIfNeeded(kind, { type: 'dm', friend });
    if (!result.ok) return;
    const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setActiveCall({
      callId,
      callKind: kind,
      direction: 'outgoing',
      peerId: friend.id,
      peerCallUid: friend.callUid,
      peerName: friend.displayName || friend.username,
      peerAvatar: friend.avatarUrl,
      initialStream: result.stream,
    });
  };

  const startGroupCall = async (kind: CallKind, group: PublicGroup) => {
    const result = await acquireStreamIfNeeded(kind, { type: 'group', group });
    if (!result.ok) return;
    const callId = `gcall-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setActiveCall({
      callId,
      callKind: kind,
      direction: 'outgoing',
      peerName: group.name,
      peerAvatar: '',
      groupId: group.id,
      groupName: group.name,
      initialStream: result.stream,
    });
  };

  const openChatWith = async (person: DirectoryUser) => {
    setActiveGroup(null);
    setInfoDrawerOpen(false);
    setReplyTo(null);
    setActiveChatFriend(person);
    if (person.friendStatus !== 'accepted') {
      setMessages([]);
      return;
    }
    try {
      const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/chat/${person.id}`);
      setMessages(res.messages);
      await loadFriendsAndGroups();
    } catch {
      setMessages([]);
    }
  };

  const handleAddFriend = async (toUserId: string) => {
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ toUserId }),
      });
      await loadFriendsAndGroups();
    } catch {
      // Ignore
    }
  };

  const handleRespondRequest = async (requestId: string, decision: 'accepted' | 'declined') => {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requestId, decision }),
      });
      await loadFriendsAndGroups();
    } catch {
      // Ignore
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingNote(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ note: noteInput }),
      });
      onUserUpdated(res.user);
      setEditingNote(false);
    } finally {
      setSavingNote(false);
    }
  };

  const handleFileAttach = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'image' | 'video'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const cloudName = runtimeConfig?.cloudinaryCloudName;
    const preset = runtimeConfig?.cloudinaryUploadPreset;
    if (cloudName && preset) {
      const form = new FormData();
      form.append('file', file);
      form.append('upload_preset', preset);
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${type}/upload`,
        { method: 'POST', body: form }
      );
      if (res.ok) {
        const data = (await res.json()) as { secure_url?: string };
        if (data.secure_url) {
          setAttachmentUrl(data.secure_url);
          setAttachmentType(type);
          return;
        }
      }
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachmentUrl(String(reader.result || ''));
      setAttachmentType(type);
    };
    reader.readAsDataURL(file);
  };

  const handleSendMessage = async (e?: React.FormEvent, quickText?: string) => {
    if (e) e.preventDefault();
    const textPayload = quickText !== undefined ? quickText : draftText;
    if (
      !activeChatFriend ||
      activeChatFriend.friendStatus !== 'accepted' ||
      (!textPayload.trim() && !attachmentUrl && !selectedShareMovie)
    ) {
      return;
    }
    try {
      const res = await apiFetch<{ message: ChatMessage }>(
        `/api/chat/${activeChatFriend.id}`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: textPayload,
            attachmentUrl: quickText ? undefined : attachmentUrl || undefined,
            attachmentType: quickText ? undefined : attachmentUrl ? attachmentType : undefined,
            sharedMediaId: quickText ? undefined : selectedShareMovie?.id,
            sharedMediaTitle: quickText ? undefined : selectedShareMovie?.title,
            replyTo: replyTo || undefined,
          }),
        }
      );
      setMessages((prev) => [...prev, res.message]);
      if (quickText === undefined) {
        setDraftText('');
        setAttachmentUrl('');
        setSelectedShareMovie(null);
        onClearPendingShare?.();
      }
      setReplyTo(null);
    } catch {
      // Ignore
    }
  };

  const handleSendDmVoiceNote = async (audioUrl: string, durationSec: number) => {
    if (!activeChatFriend || activeChatFriend.friendStatus !== 'accepted') {
      throw new Error('Confirm friendship before sending voice notes.');
    }
    const res = await apiFetch<{ message: ChatMessage }>(`/api/chat/${activeChatFriend.id}`, {
      method: 'POST',
      body: JSON.stringify({
        text: '',
        attachmentUrl: audioUrl,
        attachmentType: 'audio',
        attachmentDuration: durationSec,
        replyTo: replyTo || undefined,
      }),
    });
    setMessages((prev) => [...prev, res.message]);
    setReplyTo(null);
  };

  const handleReactDm = async (messageId: string, emoji: string) => {
    if (!activeChatFriend) return;
    try {
      const res = await apiFetch<{ message: ChatMessage }>(
        `/api/chat/${activeChatFriend.id}/react`,
        {
          method: 'POST',
          body: JSON.stringify({ messageId, emoji }),
        }
      );
      setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
    } catch {
      // Ignore
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      const res = await apiFetch<{ group: PublicGroup }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newGroupName,
          description: newGroupDesc,
          icon: newGroupIcon,
        }),
      });
      setPublicGroups((prev) => [res.group, ...prev]);
      setNewGroupName('');
      setNewGroupDesc('');
      setShowCreateGroup(false);
      setActiveGroup(res.group);
    } catch {
      // Ignore
    }
  };

  const handleAddMemberToGroup = async (groupId: string, userId?: string) => {
    try {
      const res = await apiFetch<{ group: PublicGroup }>(`/api/groups/${groupId}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setActiveGroup((prev) => (prev?.id === groupId ? res.group : prev));
      setPublicGroups((prev) => prev.map((g) => (g.id === groupId ? res.group : g)));
      setShowAddMember(false);
    } catch {
      // Ignore
    }
  };

  const handleSendGroupMessage = async (e?: React.FormEvent, quickText?: string) => {
    if (e) e.preventDefault();
    const textPayload = quickText !== undefined ? quickText : groupDraft;
    if (!activeGroup || (!textPayload.trim() && !selectedShareMovie)) return;
    try {
      const res = await apiFetch<{ group: PublicGroup }>(
        `/api/groups/${activeGroup.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: textPayload,
            sharedMediaId: quickText ? undefined : selectedShareMovie?.id,
            sharedMediaTitle: quickText ? undefined : selectedShareMovie?.title,
            replyTo: replyTo || undefined,
          }),
        }
      );
      setActiveGroup(res.group);
      setPublicGroups((prev) =>
        prev.map((g) => (g.id === res.group.id ? res.group : g))
      );
      if (quickText === undefined) {
        setGroupDraft('');
        setSelectedShareMovie(null);
        onClearPendingShare?.();
      }
      setReplyTo(null);
    } catch {
      // Ignore
    }
  };

  const handleSendGroupVoiceNote = async (audioUrl: string, durationSec: number) => {
    if (!activeGroup) throw new Error('Select a group first.');
    const res = await apiFetch<{ group: PublicGroup }>(
      `/api/groups/${activeGroup.id}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          text: '',
          attachmentUrl: audioUrl,
          attachmentType: 'audio',
          attachmentDuration: durationSec,
          replyTo: replyTo || undefined,
        }),
      }
    );
    setActiveGroup(res.group);
    setPublicGroups((prev) => prev.map((g) => (g.id === res.group.id ? res.group : g)));
    setReplyTo(null);
  };

  const handleReactGroup = async (messageId: string, emoji: string) => {
    if (!activeGroup) return;
    try {
      const res = await apiFetch<{ group: PublicGroup }>(`/api/groups/${activeGroup.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ messageId, emoji }),
      });
      setActiveGroup(res.group);
      setPublicGroups((prev) =>
        prev.map((g) => (g.id === res.group.id ? res.group : g))
      );
    } catch {
      // Ignore
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setEditAvatar(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    setSettingsFeedback('');
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName: editUsername,
          username: editUsername,
          bio: editBio,
          avatarUrl: editAvatar,
          chatTheme: 'cyber-green',
          countryCode: editCountry,
        }),
      });
      onUserUpdated(res.user);
      setEditUsername(res.user.username);
      setSettingsFeedback('Profile saved permanently.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdFeedback('');
    if (!pwdCurrentPassword) {
      setPwdError('Current password is required.');
      return;
    }
    if (pwdNewPassword.length < 6) {
      setPwdError('New password must be at least 6 characters.');
      return;
    }
    if (pwdNewPassword !== pwdConfirmPassword) {
      setPwdError('New passwords do not match.');
      return;
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: pwdCurrentPassword,
          newPassword: pwdNewPassword,
        }),
      });
      onUserUpdated(res.user);
      setPwdCurrentPassword('');
      setPwdNewPassword('');
      setPwdConfirmPassword('');
      setPwdFeedback('Password updated permanently.');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  const currentTheme = CYBER_GREEN_CHAT_THEME;

  const followingSet = new Set(user.following || []);
  const myFollowers = directory.filter((u) => (u.following || []).includes(user.id));
  const myFollowingUsers = directory.filter((u) => followingSet.has(u.id));
  const allFriends = directory.filter((u) => u.friendStatus === 'accepted');
  const watchlistMovies = media.filter((m) => (user.watchlist || []).includes(m.id));

  const filteredDirectory = directory.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    return (
      !q ||
      u.username.toLowerCase().includes(q) ||
      (u.displayName || '').toLowerCase().includes(q)
    );
  });
  const myFriends = filteredDirectory.filter((u) => u.friendStatus === 'accepted');
  const shareableMovies = media
    .filter((m) => m.kind === 'agasobanuye' || m.kind === 'trailer' || m.kind === 'reel')
    .slice(0, 12);

  return (
    <div className="min-h-screen bg-[#050806] pb-24">
      <header className="sticky top-0 z-30 border-b border-[#00FF66]/20 bg-[#050806]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Back to Home"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
            >
              <ArrowLeft size={16} weight="bold" />
            </button>
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-bold text-white sm:text-lg">
                <span className="text-[#00FF66]">P</span>K Al<span className="text-[#00FF66]">l</span> · Kein <span className="text-[#00FF66]">Lite</span>
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                Notes, Public Groups, Confirmed Friends &amp; Settings
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPremium}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF66]"
          >
            <Crown size={14} weight="duotone" />
            <span>{formatLocalPrice(0.35, user, 500)}</span>
          </button>
        </div>

        {/* Sub-navigation tabs */}
        <div className="no-scrollbar mx-auto flex max-w-5xl items-center gap-1.5 overflow-x-auto px-4 pb-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setActiveTab('find');
              setActiveChatFriend(null);
              setActiveGroup(null);
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'find'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'border border-white/10 bg-[#0B110D] text-neutral-300'
            }`}
          >
            <UsersThree size={15} weight="duotone" />
            Find Friends
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('friends');
              setActiveChatFriend(null);
              setActiveGroup(null);
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'friends'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'border border-white/10 bg-[#0B110D] text-neutral-300'
            }`}
          >
            <UserCheck size={15} weight="duotone" />
            My Friends ({myFriends.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('groups');
              setActiveChatFriend(null);
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'groups'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'border border-white/10 bg-[#0B110D] text-neutral-300'
            }`}
          >
            <GlobeHemisphereWest size={15} weight="duotone" />
            Public Groups ({publicGroups.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('requests');
              setActiveChatFriend(null);
              setActiveGroup(null);
            }}
            className={`relative flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'requests'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'border border-white/10 bg-[#0B110D] text-neutral-300'
            }`}
          >
            <Bell size={15} weight="duotone" />
            Notifications
            {incomingRequests.length > 0 ? (
              <span className="font-mono-tabular rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {incomingRequests.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setActiveChatFriend(null);
              setActiveGroup(null);
            }}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'settings'
                ? 'bg-[#00FF66] text-[#050806]'
                : 'border border-white/10 bg-[#0B110D] text-neutral-300'
            }`}
          >
            <GearSix size={15} weight="duotone" />
            Settings
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-5 sm:px-6">
        {/* Pending Share Media Banner */}
        {selectedShareMovie ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <FilmReel size={18} weight="duotone" className="text-[#00FF66]" />
              <span className="text-white">
                Ready to share in chat: <strong className="text-[#00FF66]">{selectedShareMovie.title}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedShareMovie(null);
                onClearPendingShare?.();
              }}
              className="text-neutral-300 hover:text-white"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {callPermissionBlocked ? (
          <CallPermissionNotice
            compact
            callKind={callPermissionBlocked.kind}
            onRetryAllow={() => {
              const { kind, target } = callPermissionBlocked;
              if (target.type === 'dm') {
                void startPrivateCall(kind, target.friend);
              } else {
                void startGroupCall(kind, target.group);
              }
            }}
            onDismiss={() => setCallPermissionBlocked(null)}
          />
        ) : null}

        {/* Instagram-style Notes Tray */}
        {!activeChatFriend && !activeGroup && activeTab !== 'settings' ? (
          <section className="rounded-2xl border border-white/10 bg-[#0B110D] p-4">
            <div className="flex items-center justify-between gap-2 pb-3">
              <p className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                Kein Lite Notes
              </p>
              <button
                type="button"
                onClick={() => setEditingNote((v) => !v)}
                className="flex items-center gap-1 text-xs font-semibold text-[#00FF66] hover:underline"
              >
                <NotePencil size={14} weight="duotone" />
                {user.note ? 'Edit Your Note' : 'Share a Note'}
              </button>
            </div>

            {editingNote ? (
              <form onSubmit={handleSaveNote} className="mb-3 flex items-center gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Share what you're watching or thinking (max 60 chars)..."
                  className="min-w-0 flex-1 rounded-xl border border-[#00FF66]/40 bg-[#050806] px-3 py-2 text-xs text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={savingNote}
                  className="rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806]"
                >
                  Save Note
                </button>
              </form>
            ) : null}

            <div className="no-scrollbar flex items-stretch gap-3 overflow-x-auto pb-1">
              <div
                onClick={() => setEditingNote(true)}
                className="flex w-28 shrink-0 cursor-pointer flex-col items-center rounded-2xl border border-[#00FF66]/30 bg-[#050806] p-2.5 text-center"
              >
                <div className="mb-1.5 min-h-[30px] rounded-xl border border-white/15 bg-[#0B110D] px-2 py-1 text-[10px] leading-tight text-neutral-200 line-clamp-2">
                  {user.note || 'Drop a note...'}
                </div>
                <UserAvatar
                  src={user.avatarUrl}
                  name={user.displayName || user.username}
                  sizeClass="h-10 w-10"
                  textClass="text-sm"
                  className="border-2 border-[#00FF66]"
                />
                <span className="mt-1 truncate w-full text-[11px] font-bold text-[#00FF66]">
                  You
                </span>
              </div>

              {directory.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => openChatWith(person)}
                  className="flex w-28 shrink-0 flex-col items-center rounded-2xl border border-white/10 bg-[#050806] p-2.5 text-center transition-colors hover:border-[#00FF66]/45"
                >
                  <div className="mb-1.5 min-h-[30px] rounded-xl border border-white/10 bg-[#0B110D] px-2 py-1 text-[10px] leading-tight text-neutral-300 line-clamp-2">
                    {person.note || `${person.flag} Online`}
                  </div>
                  <UserAvatar
                    src={person.avatarUrl}
                    name={person.displayName || person.username}
                    sizeClass="h-10 w-10"
                    textClass="text-sm"
                    className="border border-white/25"
                  />
                  <span className="mt-1 truncate w-full text-[11px] font-semibold text-white">
                    {person.displayName || person.username}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {activeCall ? (
          <CallOverlay
            currentUser={user}
            session={activeCall}
            onClose={() => setActiveCall(null)}
          />
        ) : null}

        {/* Private 1-on-1 DM Thread */}
        {activeChatFriend ? (
          <section className="relative overflow-hidden rounded-2xl border border-[#00FF66]/30 bg-[#0B110D]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#050806] px-4 py-3">
              <div className="flex items-center gap-3">
                <UserAvatar
                  src={activeChatFriend.avatarUrl}
                  name={activeChatFriend.displayName || activeChatFriend.username}
                  sizeClass="h-10 w-10"
                  textClass="text-sm"
                  className="border border-[#00FF66]/50"
                />
                <div>
                  <p className="text-sm font-bold text-white">
                    {activeChatFriend.flag}{' '}
                    <UserNameWithBadge
                      name={activeChatFriend.displayName || activeChatFriend.username}
                      isAdmin={activeChatFriend.isAdmin}
                      isVerified={activeChatFriend.isVerified}
                      badgeSize={13}
                    />
                  </p>
                  <p className="text-[11px] text-[#00FF66]">
                    {activeChatFriend.friendStatus === 'accepted'
                      ? 'Confirmed Friend · Kein Lite Chat'
                      : 'Direct Chat Locked — Friendship Required'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title="Audio Call"
                  aria-label={`Audio call ${activeChatFriend.displayName || activeChatFriend.username}`}
                  onClick={() => void startPrivateCall('audio', activeChatFriend)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                >
                  <Phone size={16} weight="duotone" />
                </button>
                <button
                  type="button"
                  title="Video Call"
                  aria-label={`Video call ${activeChatFriend.displayName || activeChatFriend.username}`}
                  onClick={() => void startPrivateCall('video', activeChatFriend)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                >
                  <VideoCamera size={16} weight="duotone" />
                </button>
                <button
                  type="button"
                  title="Conversation Info"
                  onClick={() => setInfoDrawerOpen((v) => !v)}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                    infoDrawerOpen
                      ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45'
                  }`}
                >
                  <Info size={16} weight="duotone" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveChatFriend(null);
                    setInfoDrawerOpen(false);
                    setReplyTo(null);
                  }}
                  className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-medium text-neutral-300 hover:text-white"
                >
                  Back
                </button>
              </div>
            </div>

            {infoDrawerOpen ? (
              <div className="border-b border-white/10 bg-[#07110B] p-4 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#00FF66]">Conversation Details</span>
                  <button
                    type="button"
                    onClick={() => setInfoDrawerOpen(false)}
                    className="text-neutral-400 hover:text-white"
                  >
                    <X size={14} weight="bold" />
                  </button>
                </div>
                <p className="text-white font-semibold">
                  {activeChatFriend.flag} {activeChatFriend.displayName || activeChatFriend.username} (@
                  {activeChatFriend.username})
                </p>
                <p className="text-neutral-400">
                  {activeChatFriend.bio || `${activeChatFriend.countryName} (${activeChatFriend.dialCode}) · PK All Member`}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void onToggleFollow(activeChatFriend.id)}
                    className={`rounded-xl px-3 py-1.5 font-semibold ${
                      followingSet.has(activeChatFriend.id)
                        ? 'border border-[#00FF66]/45 bg-[#00FF66]/15 text-[#00FF66]'
                        : 'bg-[#00FF66] text-[#050806]'
                    }`}
                  >
                    {followingSet.has(activeChatFriend.id) ? 'Following' : 'Follow'}
                  </button>
                  <span className="text-[11px] text-neutral-400">
                    Direct friend channel · Mutual friends only
                  </span>
                </div>
              </div>
            ) : null}

            {activeChatFriend.friendStatus !== 'accepted' ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/35 bg-amber-400/10 text-amber-300">
                  <Lock size={28} weight="duotone" />
                </div>
                <h3 className="font-display text-base font-bold text-white">
                  Direct Chat Requires Friend Confirmation
                </h3>
                <p className="max-w-sm text-xs leading-relaxed text-neutral-400">
                  Only confirmed friends can exchange direct messages, photos, and videos with{' '}
                  <strong className="text-white">
                    {activeChatFriend.displayName || activeChatFriend.username}
                  </strong>
                  . Public Groups remain open to everyone.
                </p>
                {activeChatFriend.friendStatus === 'pending' &&
                activeChatFriend.requestDirection === 'incoming' &&
                activeChatFriend.requestId ? (
                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(activeChatFriend.requestId!, 'accepted')}
                      className="flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806]"
                    >
                      <Check size={14} weight="bold" />
                      Confirm Friend Request
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(activeChatFriend.requestId!, 'declined')}
                      className="rounded-xl border border-white/15 px-4 py-2 text-xs text-neutral-300"
                    >
                      Decline
                    </button>
                  </div>
                ) : activeChatFriend.friendStatus === 'pending' ? (
                  <span className="mt-1 rounded-xl border border-white/15 bg-[#050806] px-4 py-2 text-xs text-neutral-300">
                    Friend request sent — waiting for confirmation
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAddFriend(activeChatFriend.id)}
                    className="mt-1 flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806]"
                  >
                    <UserPlus size={15} weight="bold" />
                    Send Friend Request
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className={`h-[50vh] space-y-3 overflow-y-auto p-4 ${currentTheme.bgClass}`}>
                  {messages.length === 0 ? (
                    <p className="py-12 text-center text-xs text-neutral-400">
                      Start a direct conversation with {activeChatFriend.username}. Send text, photos, videos, or PK All movies.
                    </p>
                  ) : (
                    messages.map((msg) => {
                      const isMine = msg.fromUserId === user.id;
                      const sharedMedia = msg.sharedMediaId
                        ? media.find((m) => m.id === msg.sharedMediaId)
                        : undefined;
                      const senderLabel = isMine
                        ? user.displayName || user.username
                        : activeChatFriend.displayName || activeChatFriend.username;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[78%] space-y-1.5 rounded-2xl px-3.5 py-2.5 text-xs shadow ${
                              isMine
                                ? currentTheme.bubbleSelf
                                : 'border border-[#00FF66]/25 bg-[#0B110D]/90 text-white'
                            }`}
                          >
                            {msg.replyTo ? (
                              <div
                                className={`rounded-xl border-l-2 px-2.5 py-1.5 text-[11px] ${
                                  isMine
                                    ? 'border-[#050806]/50 bg-black/15 text-[#050806]'
                                    : 'border-[#00FF66] bg-[#050806]/70 text-neutral-300'
                                }`}
                              >
                                <p className="font-bold">{msg.replyTo.senderName}</p>
                                <p className="truncate opacity-85">{msg.replyTo.text}</p>
                              </div>
                            ) : null}

                            {msg.attachmentUrl ? (
                              msg.attachmentType === 'audio' ? (
                                <VoiceNotePlayer
                                  src={msg.attachmentUrl}
                                  duration={msg.attachmentDuration}
                                  isMine={isMine}
                                />
                              ) : msg.attachmentType === 'video' ? (
                                <div className="relative">
                                  <video
                                    id={`chat-vid-${msg.id}`}
                                    src={msg.attachmentUrl}
                                    controls
                                    playsInline
                                    className="max-h-48 w-full rounded-xl bg-black"
                                  />
                                  <button
                                    type="button"
                                    title="Expand full screen"
                                    aria-label="Expand video full screen"
                                    onClick={() => {
                                      const el = document.getElementById(`chat-vid-${msg.id}`) as
                                        | (HTMLVideoElement & {
                                            webkitRequestFullscreen?: () => Promise<void> | void;
                                            webkitEnterFullscreen?: () => void;
                                          })
                                        | null;
                                      if (!el) return;
                                      if (el.requestFullscreen) {
                                        void el.requestFullscreen().catch(() => {});
                                      } else if (el.webkitRequestFullscreen) {
                                        void el.webkitRequestFullscreen();
                                      } else if (el.webkitEnterFullscreen) {
                                        el.webkitEnterFullscreen();
                                      }
                                    }}
                                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/70 text-white hover:text-[#00FF66]"
                                  >
                                    <CornersOut size={14} weight="bold" />
                                  </button>
                                </div>
                              ) : (
                                <img
                                  src={msg.attachmentUrl}
                                  alt="Attachment"
                                  referrerPolicy="no-referrer"
                                  className="max-h-52 w-full rounded-xl object-cover"
                                />
                              )
                            ) : null}

                            {msg.sharedMediaTitle ? (
                              <div
                                onClick={() => sharedMedia && onOpenWatchMedia?.(sharedMedia)}
                                className="cursor-pointer rounded-xl border border-black/20 bg-black/20 p-2.5"
                              >
                                <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                                  PK All Movie Card
                                </p>
                                <p className="font-bold">{msg.sharedMediaTitle}</p>
                              </div>
                            ) : null}

                            {msg.text ? <p className="leading-relaxed">{msg.text}</p> : null}

                            <div className="flex items-center justify-between gap-3 pt-1">
                              <div className="flex items-center gap-1">
                                {REACTION_EMOJIS.map((emoji) => {
                                  const active = (msg.reactions || []).includes(emoji);
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => handleReactDm(msg.id, emoji)}
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                        active
                                          ? 'bg-black/30 ring-1 ring-white/40'
                                          : 'opacity-65 hover:opacity-100'
                                      }`}
                                    >
                                      {emoji}
                                    </button>
                                  );
                                })}
                                <button
                                  type="button"
                                  title="Reply"
                                  onClick={() =>
                                      setReplyTo({
                                        senderName: senderLabel,
                                        text:
                                          msg.text ||
                                          (msg.attachmentType === 'audio'
                                            ? 'Voice note'
                                            : msg.sharedMediaTitle || 'Attachment'),
                                      })
                                  }
                                  className="rounded-full px-1.5 py-0.5 text-[10px] opacity-75 hover:opacity-100"
                                >
                                  <ArrowBendUpLeft size={12} weight="bold" />
                                </button>
                              </div>
                              <span
                                className={`font-mono-tabular text-[10px] ${
                                  isMine ? 'text-[#050806]/70' : 'text-neutral-400'
                                }`}
                              >
                                {new Date(msg.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={(e) => handleSendMessage(e)}
                  className="space-y-2 border-t border-white/10 bg-[#050806] p-3"
                >
                  {replyTo ? (
                    <div className="flex items-center justify-between rounded-xl border border-[#00FF66]/35 bg-[#0B110D] px-3 py-1.5 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-[#00FF66]">
                          Replying to {replyTo.senderName}:{' '}
                        </span>
                        <span className="truncate text-neutral-300">{replyTo.text}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTo(null)}
                        aria-label="Cancel reply"
                        className="text-neutral-400 hover:text-white"
                      >
                        <X size={14} weight="bold" />
                      </button>
                    </div>
                  ) : null}

                  {showMoviePicker ? (
                    <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                      {shareableMovies.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSelectedShareMovie(m);
                            setShowMoviePicker(false);
                          }}
                          className="shrink-0 rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-[11px] text-white hover:border-[#00FF66]"
                        >
                          🎬 {m.title}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {attachmentUrl ? (
                    <div className="flex items-center justify-between rounded-xl border border-[#00FF66]/30 bg-[#0B110D] px-3 py-1.5 text-xs text-[#00FF66]">
                      <span>{attachmentType === 'video' ? 'Video attached' : 'Photo attached'}</span>
                      <button
                        type="button"
                        onClick={() => setAttachmentUrl('')}
                        className="text-neutral-400 hover:text-white"
                      >
                        <X size={16} weight="bold" />
                      </button>
                    </div>
                  ) : null}

                  <div className="flex items-center gap-2">
                    {dmRecordingVoice ? (
                      <VoiceNoteRecorder
                        runtimeConfig={runtimeConfig}
                        onSendVoiceNote={handleSendDmVoiceNote}
                        onRecordingChange={setDmRecordingVoice}
                      />
                    ) : (
                      <>
                        <label
                          title="Send Photo"
                          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                        >
                          <Image size={18} weight="duotone" />
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleFileAttach(e, 'image')}
                            className="hidden"
                          />
                        </label>
                        <label
                          title="Send Video"
                          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                        >
                          <VideoCamera size={18} weight="duotone" />
                          <input
                            type="file"
                            accept="video/*"
                            onChange={(e) => handleFileAttach(e, 'video')}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          title="Share PK All Movie"
                          onClick={() => setShowMoviePicker((v) => !v)}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                        >
                          <FilmReel size={18} weight="duotone" />
                        </button>
                        <input
                          type="text"
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          placeholder={`Message ${activeChatFriend.username}...`}
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#00FF66]"
                        />
                        <VoiceNoteRecorder
                          runtimeConfig={runtimeConfig}
                          onSendVoiceNote={handleSendDmVoiceNote}
                          onRecordingChange={setDmRecordingVoice}
                        />
                        <button
                          type="button"
                          title="Send quick heart"
                          onClick={() => void handleSendMessage(undefined, '❤️')}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
                        >
                          <Heart size={16} weight="fill" />
                        </button>
                        <button
                          type="submit"
                          className="flex h-10 items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 text-xs font-bold text-[#050806]"
                        >
                          <PaperPlaneTilt size={16} weight="fill" />
                          Send
                        </button>
                      </>
                    )}
                  </div>
                </form>
              </>
            )}
          </section>
        ) : activeGroup ? (
          /* Public Group Thread */
          <section className="overflow-hidden rounded-2xl border border-[#00FF66]/30 bg-[#0B110D]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#050806] px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 text-xl">
                  {activeGroup.icon}
                </span>
                <div>
                  <p className="text-sm font-bold text-white">{activeGroup.name}</p>
                  <p className="text-[11px] text-[#00FF66]">
                    Public Group · {activeGroup.members.length} Members
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title="Group Audio Call"
                  onClick={() => void startGroupCall('audio', activeGroup)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                >
                  <Phone size={15} weight="duotone" />
                </button>
                <button
                  type="button"
                  title="Group Video Call"
                  onClick={() => void startGroupCall('video', activeGroup)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                >
                  <VideoCamera size={15} weight="duotone" />
                </button>
                <button
                  type="button"
                  title="Group Info"
                  onClick={() => setInfoDrawerOpen((v) => !v)}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                    infoDrawerOpen
                      ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                      : 'border-white/15 bg-[#0B110D] text-neutral-200 hover:border-[#00FF66]/45'
                  }`}
                >
                  <Info size={15} weight="duotone" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="flex items-center gap-1 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF66]"
                >
                  <UserPlus size={14} weight="bold" />
                  Add People
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveGroup(null);
                    setInfoDrawerOpen(false);
                    setReplyTo(null);
                  }}
                  className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-medium text-neutral-300 hover:text-white"
                >
                  Back
                </button>
              </div>
            </div>

            {infoDrawerOpen ? (
              <div className="border-b border-white/10 bg-[#07110B] p-4 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#00FF66]">Public Group Info</span>
                  <button
                    type="button"
                    onClick={() => setInfoDrawerOpen(false)}
                    className="text-neutral-400 hover:text-white"
                  >
                    <X size={14} weight="bold" />
                  </button>
                </div>
                <p className="text-neutral-300">{activeGroup.description || 'Open community discussion room.'}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeGroup.members.map((memberId) => {
                    const m =
                      memberId === user.id
                        ? user
                        : directory.find((d) => d.id === memberId);
                    if (!m) return null;
                    return (
                      <span
                        key={memberId}
                        className="rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1 text-[11px] text-white"
                      >
                        {m.flag} {m.displayName || m.username}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {showAddMember ? (
              <div className="border-b border-white/10 bg-[#07110B] p-3">
                <p className="mb-2 text-xs font-semibold text-[#00FF66]">
                  Anyone in a Public Group can add members:
                </p>
                <div className="flex flex-wrap gap-2">
                  {directory.map((person) => {
                    const alreadyIn = activeGroup.members.includes(person.id);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        disabled={alreadyIn}
                        onClick={() => handleAddMemberToGroup(activeGroup.id, person.id)}
                        className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs ${
                          alreadyIn
                            ? 'border border-white/10 text-neutral-500'
                            : 'border border-[#00FF66]/35 bg-[#050806] text-white hover:bg-[#00FF66]/15'
                        }`}
                      >
                        <span>
                          {person.flag} {person.username}
                        </span>
                        {alreadyIn ? <Check size={12} /> : <Plus size={12} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className={`h-[48vh] space-y-3 overflow-y-auto p-4 ${currentTheme.bgClass}`}>
              {activeGroup.messages.length === 0 ? (
                <p className="py-12 text-center text-xs text-neutral-400">
                  Welcome to {activeGroup.name}. Say hello or share an Agasobanuyekeinnow movie!
                </p>
              ) : (
                activeGroup.messages.map((msg) => {
                  const isMine = msg.senderId === user.id;
                  const sharedMedia = msg.sharedMediaId
                    ? media.find((m) => m.id === msg.sharedMediaId)
                    : undefined;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[80%] space-y-1.5 rounded-2xl px-3.5 py-2.5 text-xs shadow ${
                          isMine
                            ? currentTheme.bubbleSelf
                            : 'border border-[#00FF66]/25 bg-[#0B110D]/90 text-white'
                        }`}
                      >
                        {!isMine ? (
                          <div className="flex items-center gap-1.5">
                            <img
                              src={msg.senderAvatar}
                              alt={msg.senderName}
                              referrerPolicy="no-referrer"
                              className="h-5 w-5 rounded-full object-cover"
                            />
                            <span className="text-[11px] font-bold text-[#00FF66]">
                              <UserNameWithBadge name={msg.senderName} badgeSize={12} />
                            </span>
                          </div>
                        ) : null}

                        {msg.replyTo ? (
                          <div
                            className={`rounded-xl border-l-2 px-2.5 py-1.5 text-[11px] ${
                              isMine
                                ? 'border-[#050806]/50 bg-black/15 text-[#050806]'
                                : 'border-[#00FF66] bg-[#050806]/70 text-neutral-300'
                            }`}
                          >
                            <p className="font-bold">{msg.replyTo.senderName}</p>
                            <p className="truncate opacity-85">{msg.replyTo.text}</p>
                          </div>
                        ) : null}

                        {msg.attachmentUrl ? (
                          msg.attachmentType === 'audio' ? (
                            <VoiceNotePlayer
                              src={msg.attachmentUrl}
                              duration={msg.attachmentDuration}
                              isMine={isMine}
                            />
                          ) : msg.attachmentType === 'video' ? (
                            <div className="relative">
                              <video
                                id={`grp-vid-${msg.id}`}
                                src={msg.attachmentUrl}
                                controls
                                playsInline
                                className="max-h-48 w-full rounded-xl bg-black"
                              />
                              <button
                                type="button"
                                title="Expand full screen"
                                aria-label="Expand video full screen"
                                onClick={() => {
                                  const el = document.getElementById(`grp-vid-${msg.id}`) as
                                    | (HTMLVideoElement & {
                                        webkitRequestFullscreen?: () => Promise<void> | void;
                                        webkitEnterFullscreen?: () => void;
                                      })
                                    | null;
                                  if (!el) return;
                                  if (el.requestFullscreen) {
                                    void el.requestFullscreen().catch(() => {});
                                  } else if (el.webkitRequestFullscreen) {
                                    void el.webkitRequestFullscreen();
                                  } else if (el.webkitEnterFullscreen) {
                                    el.webkitEnterFullscreen();
                                  }
                                }}
                                className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/70 text-white hover:text-[#00FF66]"
                              >
                                <CornersOut size={14} weight="bold" />
                              </button>
                            </div>
                          ) : (
                            <img
                              src={msg.attachmentUrl}
                              alt="Attachment"
                              referrerPolicy="no-referrer"
                              className="max-h-52 w-full rounded-xl object-cover"
                            />
                          )
                        ) : null}

                        {msg.sharedMediaTitle ? (
                          <div
                            onClick={() => sharedMedia && onOpenWatchMedia?.(sharedMedia)}
                            className="cursor-pointer rounded-xl border border-black/20 bg-black/20 p-2.5"
                          >
                            <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                              Shared PK All Movie
                            </p>
                            <p className="font-bold">{msg.sharedMediaTitle}</p>
                          </div>
                        ) : null}

                        {msg.text ? <p className="leading-relaxed">{msg.text}</p> : null}

                        <div className="flex items-center justify-between gap-3 pt-1">
                          <div className="flex items-center gap-1">
                            {REACTION_EMOJIS.map((emoji) => {
                              const active = msg.reactions.includes(emoji);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => handleReactGroup(msg.id, emoji)}
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                    active
                                      ? 'bg-black/30 ring-1 ring-white/40'
                                      : 'opacity-65 hover:opacity-100'
                                  }`}
                                >
                                  {emoji}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              title="Reply"
                              onClick={() =>
                                setReplyTo({
                                  senderName: msg.senderName,
                                  text:
                                    msg.text ||
                                    (msg.attachmentType === 'audio'
                                      ? 'Voice note'
                                      : msg.sharedMediaTitle || 'Movie Share'),
                                })
                              }
                              className="rounded-full px-1.5 py-0.5 text-[10px] opacity-75 hover:opacity-100"
                            >
                              <ArrowBendUpLeft size={12} weight="bold" />
                            </button>
                          </div>
                          <span
                            className={`font-mono-tabular text-[10px] ${
                              isMine ? 'text-[#050806]/70' : 'text-neutral-400'
                            }`}
                          >
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={(e) => handleSendGroupMessage(e)}
              className="space-y-2 border-t border-white/10 bg-[#050806] p-3"
            >
              {replyTo ? (
                <div className="flex items-center justify-between rounded-xl border border-[#00FF66]/35 bg-[#0B110D] px-3 py-1.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[#00FF66]">
                      Replying to {replyTo.senderName}:{' '}
                    </span>
                    <span className="truncate text-neutral-300">{replyTo.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Cancel reply"
                    className="text-neutral-400 hover:text-white"
                  >
                    <X size={14} weight="bold" />
                  </button>
                </div>
              ) : null}

              {showMoviePicker ? (
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                  {shareableMovies.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedShareMovie(m);
                        setShowMoviePicker(false);
                      }}
                      className="shrink-0 rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-[11px] text-white hover:border-[#00FF66]"
                    >
                      🎬 {m.title}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                {groupRecordingVoice ? (
                  <VoiceNoteRecorder
                    runtimeConfig={runtimeConfig}
                    onSendVoiceNote={handleSendGroupVoiceNote}
                    onRecordingChange={setGroupRecordingVoice}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      title="Share PK All Movie"
                      onClick={() => setShowMoviePicker((v) => !v)}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0B110D] text-neutral-300 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                    >
                      <FilmReel size={18} weight="duotone" />
                    </button>
                    <input
                      type="text"
                      value={groupDraft}
                      onChange={(e) => setGroupDraft(e.target.value)}
                      placeholder={`Message ${activeGroup.name}...`}
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#00FF66]"
                    />
                    <VoiceNoteRecorder
                      runtimeConfig={runtimeConfig}
                      onSendVoiceNote={handleSendGroupVoiceNote}
                      onRecordingChange={setGroupRecordingVoice}
                    />
                    <button
                      type="button"
                      title="Send quick heart"
                      onClick={() => void handleSendGroupMessage(undefined, '❤️')}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
                    >
                      <Heart size={16} weight="fill" />
                    </button>
                    <button
                      type="submit"
                      className="flex h-10 items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 text-xs font-bold text-[#050806]"
                    >
                      <PaperPlaneTilt size={16} weight="fill" />
                      Send
                    </button>
                  </>
                )}
              </div>
            </form>
          </section>
        ) : activeTab === 'groups' ? (
          /* Public Groups Directory */
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Open Public Groups
                </h2>
                <p className="text-xs text-neutral-400">
                  Join any public community room without waiting for approval — Direct DMs stay strictly friend-confirmed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateGroup((v) => !v)}
                className="flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806]"
              >
                <Plus size={15} weight="bold" />
                Create Public Group
              </button>
            </div>

            {showCreateGroup ? (
              <form
                onSubmit={handleCreateGroup}
                className="space-y-3 rounded-2xl border border-[#00FF66]/35 bg-[#0B110D] p-4"
              >
                <div className="grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="Group name..."
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-sm text-white outline-none focus:border-[#00FF66]"
                  />
                  <input
                    type="text"
                    value={newGroupIcon}
                    onChange={(e) => setNewGroupIcon(e.target.value)}
                    placeholder="Emoji"
                    className="rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-sm text-white outline-none focus:border-[#00FF66]"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-bold text-[#050806]"
                  >
                    Launch Group
                  </button>
                </div>
                <input
                  type="text"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder="Short topic or rules..."
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </form>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              {publicGroups.map((grp) => {
                const joined = grp.members.includes(user.id);
                const addablePeople = directory.slice(0, 6);
                return (
                  <div
                    key={grp.id}
                    className="flex flex-col rounded-2xl border border-white/10 bg-[#0B110D] p-4"
                  >
                    {/* Top Row: Group Profile + Name on left, Join & Chat button on side */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#00FF66]/40 bg-[#00FF66]/10 text-2xl shadow-inner shadow-[#00FF66]/15">
                          {grp.icon}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">{grp.name}</p>
                          <p className="mt-0.5 truncate text-[11px] font-medium text-[#00FF66]">
                            {grp.members.length} Members · {grp.messages.length} Msgs
                          </p>
                        </div>
                      </div>

                      {!joined ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await handleAddMemberToGroup(grp.id, user.id);
                            setActiveGroup(grp);
                          }}
                          className="shrink-0 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806] shadow-md shadow-[#00FF66]/20 hover:bg-[#00E676]"
                        >
                          Join &amp; Chat
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setActiveGroup(grp)}
                          className="shrink-0 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 px-3.5 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                        >
                          Join &amp; Chat
                        </button>
                      )}
                    </div>

                    {grp.description ? (
                      <p className="mt-2 line-clamp-2 text-xs text-neutral-400">
                        {grp.description}
                      </p>
                    ) : null}

                    {/* Add Friends section directly below Join & Chat */}
                    <div className="mt-3.5 space-y-2 border-t border-white/10 pt-3">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-300">
                          <UserPlus size={13} weight="bold" className="text-[#00FF66]" />
                          Add Friends
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('find')}
                          className="text-[11px] font-semibold text-[#00FF66] hover:underline"
                        >
                          See All
                        </button>
                      </div>

                      {addablePeople.length === 0 ? (
                        <p className="text-[11px] text-neutral-500">
                          No other members found yet.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {addablePeople.slice(0, 3).map((person) => {
                            const inGroup = grp.members.includes(person.id);
                            return (
                              <div
                                key={`${grp.id}-add-${person.id}`}
                                className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-[#050806] px-2.5 py-2"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <UserAvatar
                                    src={person.avatarUrl}
                                    name={person.displayName || person.username}
                                    sizeClass="h-8 w-8"
                                    textClass="text-xs"
                                    className="border border-[#00FF66]/35"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-white">
                                      {person.flag}{' '}
                                      <UserNameWithBadge
                                        name={person.displayName || person.username}
                                        isAdmin={person.isAdmin}
                                        isVerified={person.isVerified}
                                        badgeSize={12}
                                      />
                                    </p>
                                    <p className="truncate text-[10px] text-neutral-400">
                                      @{person.username}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {person.friendStatus === 'none' ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleAddFriend(person.id)}
                                      className="rounded-lg border border-white/15 bg-[#0B110D] px-2 py-1 text-[10px] font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
                                    >
                                      + Friend
                                    </button>
                                  ) : person.friendStatus === 'pending' ? (
                                    <span className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-neutral-400">
                                      Pending
                                    </span>
                                  ) : null}

                                  {inGroup ? (
                                    <span className="flex items-center gap-1 rounded-lg bg-[#00FF66]/10 px-2 py-1 text-[10px] font-semibold text-[#00FF66]">
                                      <Check size={11} weight="bold" />
                                      In Group
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleAddMemberToGroup(grp.id, person.id)}
                                      className="flex items-center gap-1 rounded-lg bg-[#00FF66]/15 px-2.5 py-1 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                                    >
                                      <Plus size={11} weight="bold" />
                                      Add
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : activeTab === 'find' || activeTab === 'friends' ? (
          <section className="space-y-4">
            <div className="relative">
              <MagnifyingGlass
                size={16}
                weight="duotone"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#00FF66]"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search users by name or @username..."
                className="w-full rounded-xl border border-[#00FF66]/25 bg-[#0B110D] py-2.5 pl-10 pr-4 text-sm text-white outline-none focus:border-[#00FF66]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {(activeTab === 'find' ? filteredDirectory : myFriends).map((person) => {
                const isFollowing = followingSet.has(person.id);
                return (
                  <div
                    key={person.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0B110D] p-3.5"
                  >
                    <div
                      onClick={() => openChatWith(person)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                    >
                      <UserAvatar
                        src={person.avatarUrl}
                        name={person.displayName || person.username}
                        sizeClass="h-12 w-12"
                        textClass="text-base"
                        className="border border-[#00FF66]/40"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">
                          {person.flag}{' '}
                          <UserNameWithBadge
                            name={person.displayName || person.username}
                            isAdmin={person.isAdmin}
                            isVerified={person.isVerified}
                            badgeSize={13}
                          />
                        </p>
                        <p className="truncate text-xs text-neutral-400">
                          @{person.username} · {person.countryName}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        title="Audio Call"
                        aria-label={`Audio call ${person.displayName || person.username}`}
                        onClick={() => void startPrivateCall('audio', person)}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00FF66]/35 bg-[#050806] text-[#00FF66] hover:bg-[#00FF66]/15"
                      >
                        <Phone size={15} weight="duotone" />
                      </button>
                      <button
                        type="button"
                        title="Video Call"
                        aria-label={`Video call ${person.displayName || person.username}`}
                        onClick={() => void startPrivateCall('video', person)}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00FF66]/35 bg-[#050806] text-[#00FF66] hover:bg-[#00FF66]/15"
                      >
                        <VideoCamera size={15} weight="duotone" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onToggleFollow(person.id)}
                        className={`rounded-xl border px-2.5 py-2 text-[11px] font-semibold ${
                          isFollowing
                            ? 'border-[#00FF66]/45 bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-white/15 bg-[#050806] text-neutral-300 hover:border-[#00FF66]/45'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>

                      {person.friendStatus === 'accepted' ? (
                        <button
                          type="button"
                          onClick={() => openChatWith(person)}
                          className="relative flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3 py-2 text-xs font-bold text-[#050806] hover:bg-[#00E676]"
                        >
                          <ChatCircleDots size={15} weight="duotone" />
                          <span>Message</span>
                          {person.unreadCount > 0 ? (
                            <span className="font-mono-tabular absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                              {person.unreadCount}
                            </span>
                          ) : null}
                        </button>
                      ) : person.friendStatus === 'pending' &&
                        person.requestDirection === 'incoming' &&
                        person.requestId ? (
                        <button
                          type="button"
                          onClick={() => handleRespondRequest(person.requestId!, 'accepted')}
                          className="flex items-center gap-1 rounded-xl bg-[#00FF66] px-3 py-2 text-xs font-bold text-[#050806]"
                        >
                          <Check size={14} weight="bold" />
                          <span>Confirm</span>
                        </button>
                      ) : person.friendStatus === 'pending' ? (
                        <span className="rounded-xl border border-white/15 px-2.5 py-2 text-[11px] text-neutral-400">
                          Pending
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddFriend(person.id)}
                          className="flex items-center gap-1 rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20"
                        >
                          <UserPlus size={14} weight="bold" />
                          <span>Add Friend</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : activeTab === 'requests' ? (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Friend Request Notifications
            </h2>
            {incomingRequests.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0B110D] p-8 text-center text-xs text-neutral-400">
                No pending friend requests right now.
              </div>
            ) : (
              incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0B110D] p-4"
                >
                  <div className="flex items-center gap-3">
                    <UserAvatar
                      src={req.fromUser.avatarUrl}
                      name={req.fromUser.displayName || req.fromUser.username}
                      sizeClass="h-11 w-11"
                      textClass="text-sm"
                    />
                    <div>
                      <p className="text-sm font-bold text-white">
                        {req.fromUser.flag} {req.fromUser.displayName || req.fromUser.username}
                      </p>
                      <p className="text-xs text-neutral-400">Wants to connect on Kein Lite</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(req.id, 'accepted')}
                      className="flex items-center gap-1 rounded-xl bg-[#00FF66] px-3.5 py-2 text-xs font-bold text-[#050806]"
                    >
                      <Check size={14} weight="bold" />
                      Allow
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(req.id, 'declined')}
                      className="rounded-xl border border-white/15 px-3 py-2 text-xs text-neutral-300"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        ) : (
          /* Enhanced Settings: Stat Cards, Username-Only Profile, App Language, Password, Discover People (NO email displayed) */
          <div className="mx-auto max-w-3xl space-y-6">
            {/* Clickable Social & Watchlist Stat Cards */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setStatModalKind('friends')}
                className="rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 text-left hover:border-[#00FF66]/45"
              >
                <p className="font-mono-tabular text-lg font-extrabold text-[#00FF66]">
                  {allFriends.length}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-neutral-300">Friends</p>
              </button>
              <button
                type="button"
                onClick={() => setStatModalKind('followers')}
                className="rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 text-left hover:border-[#00FF66]/45"
              >
                <p className="font-mono-tabular text-lg font-extrabold text-[#00FF66]">
                  {myFollowers.length}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-neutral-300">Followers</p>
              </button>
              <button
                type="button"
                onClick={() => setStatModalKind('following')}
                className="rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 text-left hover:border-[#00FF66]/45"
              >
                <p className="font-mono-tabular text-lg font-extrabold text-[#00FF66]">
                  {myFollowingUsers.length}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-neutral-300">Following</p>
              </button>
              <button
                type="button"
                onClick={() => setStatModalKind('watchlist')}
                className="rounded-2xl border border-white/10 bg-[#0B110D] p-3.5 text-left hover:border-[#00FF66]/45"
              >
                <p className="font-mono-tabular text-lg font-extrabold text-[#00FF66]">
                  {watchlistMovies.length}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-neutral-300">Saved Movies</p>
              </button>
            </section>

            {statModalKind ? (
              <section className="rounded-2xl border border-[#00FF66]/35 bg-[#0B110D] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#00FF66] capitalize">
                    {statModalKind === 'watchlist' ? 'Saved Watchlist' : statModalKind}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setStatModalKind(null)}
                    className="text-neutral-400 hover:text-white"
                  >
                    <X size={16} weight="bold" />
                  </button>
                </div>
                {statModalKind === 'watchlist' ? (
                  watchlistMovies.length === 0 ? (
                    <p className="text-xs text-neutral-400">No saved movies yet.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {watchlistMovies.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onOpenWatchMedia?.(m)}
                          className="rounded-xl border border-white/10 bg-[#050806] p-2.5 text-left hover:border-[#00FF66]"
                        >
                          <p className="truncate text-xs font-bold text-white">{m.title}</p>
                          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] text-[#00FF66]">
                            {m.translatorName ? (
                              <img
                                src={m.translatorAvatar || resolveTranslatorAvatar(m.translatorName)}
                                alt={m.translatorName}
                                referrerPolicy="no-referrer"
                                className="h-4 w-4 shrink-0 rounded-full border border-[#00FF66]/55 object-cover"
                              />
                            ) : null}
                            <span className="truncate">{m.translatorName || m.category}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  (() => {
                    const list =
                      statModalKind === 'friends'
                        ? allFriends
                        : statModalKind === 'followers'
                          ? myFollowers
                          : myFollowingUsers;
                    if (list.length === 0) {
                      return <p className="text-xs text-neutral-400">No accounts in this list yet.</p>;
                    }
                    return (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {list.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <UserAvatar
                                src={u.avatarUrl}
                                name={u.displayName || u.username}
                                sizeClass="h-8 w-8"
                                textClass="text-xs"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-bold text-white">
                                  {u.flag} {u.displayName || u.username}
                                </p>
                                <p className="truncate text-[10px] text-neutral-400">@{u.username}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openChatWith(u)}
                              className="rounded-lg bg-[#00FF66]/15 px-2.5 py-1 text-[11px] font-semibold text-[#00FF66]"
                            >
                              Open
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })()
                )}
              </section>
            ) : null}

            {/* Card 1: Profile & Bio */}
            <section className="rounded-2xl border border-white/10 bg-[#0B110D] p-5">
              <h2 className="font-display text-base font-bold text-white">
                Profile &amp; Bio
              </h2>
              <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center gap-4">
                  <UserAvatar
                    src={editAvatar}
                    name={editUsername || user.username}
                    sizeClass="h-16 w-16"
                    textClass="text-2xl"
                    className="border-2 border-[#00FF66]"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3.5 py-2 text-xs font-semibold text-[#00FF66] hover:bg-[#00FF66]/20">
                      Upload New Photo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleAvatarUpload}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setEditAvatar('')}
                      className="flex items-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-xs text-neutral-300 hover:text-red-300"
                    >
                      <Trash size={13} weight="duotone" />
                      Remove
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300">Username</label>
                  <div className="mt-1 flex items-center gap-2 rounded-xl border border-white/15 bg-[#050806] px-3 py-2.5 focus-within:border-[#00FF66]">
                    <span className="text-sm font-bold text-[#00FF66]">@</span>
                    <input
                      type="text"
                      required
                      maxLength={28}
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none"
                    />
                    {user.isAdmin || user.isVerified ? (
                      <VerifiedBadge size={15} title="Verified" />
                    ) : null}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300">Bio</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Movie lover, gamer, creator..."
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2.5 text-sm text-white outline-none focus:border-[#00FF66]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-300">Country</label>
                  <select
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2.5 text-sm text-white outline-none focus:border-[#00FF66]"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name} ({c.dialCode})
                      </option>
                    ))}
                  </select>
                </div>

                {settingsError ? (
                  <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {settingsError}
                  </p>
                ) : null}
                {settingsFeedback ? (
                  <p className="rounded-xl border border-[#00FF66]/35 bg-[#00FF66]/10 px-3 py-2 text-xs text-[#00FF66]">
                    {settingsFeedback}
                  </p>
                ) : null}

                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#00FF66] py-3 text-sm font-bold text-[#050806] hover:bg-[#00E676]"
                >
                  Save Profile
                </button>
              </form>
            </section>

            {/* Quick App Language Selector */}
            <section className="rounded-2xl border border-white/10 bg-[#0B110D] p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-white">App Language</h3>
              <div className="grid grid-cols-3 gap-2">
                {(['rw', 'fr', 'en'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onSelectLanguage(code)}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2 text-xs font-bold ${
                      lang === code
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-white/10 bg-[#050806] text-neutral-300'
                    }`}
                  >
                    <span>{I18N[code].flag}</span>
                    <span>{I18N[code].name}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Security Card: Change Password only (email intentionally hidden in Settings) */}
            <form
              onSubmit={handleUpdatePassword}
              className="rounded-2xl border border-white/10 bg-[#0B110D] p-5 space-y-3"
            >
              <h3 className="font-display text-base font-bold text-white">Security Password</h3>
              <div>
                <label className="block text-xs text-neutral-300">Current Password</label>
                <input
                  type="password"
                  required
                  value={pwdCurrentPassword}
                  onChange={(e) => setPwdCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-sm text-white outline-none focus:border-[#00FF66]"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-neutral-300">New Password</label>
                  <input
                    type="password"
                    required
                    value={pwdNewPassword}
                    onChange={(e) => setPwdNewPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-sm text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-300">Confirm New Password</label>
                  <input
                    type="password"
                    required
                    value={pwdConfirmPassword}
                    onChange={(e) => setPwdConfirmPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-sm text-white outline-none focus:border-[#00FF66]"
                  />
                </div>
              </div>
              {pwdError ? <p className="text-xs text-red-300">{pwdError}</p> : null}
              {pwdFeedback ? <p className="text-xs text-[#00FF66]">{pwdFeedback}</p> : null}
              <button
                type="submit"
                className="w-full rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 py-2.5 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
              >
                {dict.btn_update_password}
              </button>
            </form>

            {/* Discover People (Follow / Following) */}
            <section className="rounded-2xl border border-white/10 bg-[#0B110D] p-5 space-y-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">Discover People</h3>
                <p className="text-xs text-neutral-400">
                  Follow PK All creators and see who follows you.
                </p>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {directory.map((person) => {
                  const isFollowing = followingSet.has(person.id);
                  const followerCount = directory.filter((d) =>
                    (d.following || []).includes(person.id)
                  ).length + (followingSet.has(person.id) ? 1 : 0);
                  return (
                    <div
                      key={`discover-${person.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#050806] px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          src={person.avatarUrl}
                          name={person.displayName || person.username}
                          sizeClass="h-9 w-9"
                          textClass="text-xs"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">
                            {person.flag} {person.displayName || person.username}
                          </p>
                          <p className="truncate text-[10px] text-neutral-400">
                            @{person.username} · {followerCount} followers
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onToggleFollow(person.id)}
                        className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-bold ${
                          isFollowing
                            ? 'border border-[#00FF66]/45 bg-[#00FF66]/15 text-[#00FF66]'
                            : 'bg-[#00FF66] text-[#050806]'
                        }`}
                      >
                        {isFollowing ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
