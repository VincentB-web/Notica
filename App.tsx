import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import { Feather } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import type { User } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';

WebBrowser.maybeCompleteAuthSession();

type Block = { id: string; type: 'paragraph' | 'image' | 'table' | 'graph'; text?: string; uri?: string; rows?: string[][]; values?: number[] };
type Note = { id: string; title: string; blocks: Block[]; updatedAt: number; pinned?: boolean };
type Task = { id: string; title: string; dueAt?: number; done: boolean; notificationId?: string };
type Filter = 'All' | 'Notes' | 'Tasks';
const STORAGE = '@notica/data-v1';
const LEGACY_STORAGE = '@stillnote/data-v1';
const COLORS = { bg: '#F7F6F2', card: '#FFFFFF', ink: '#25251F', secondary: '#818078', muted: '#A6A49B', line: '#EAE8E1', green: '#4C6956', pale: '#E8EEE8', peach: '#F7E9DF', yellow: '#F4F0E2', blue: '#E8EDF1' };
const uid = () => Math.random().toString(36).slice(2, 10);
const initialNotes: Note[] = [
  { id: 'welcome', title: 'A little space for your thoughts', blocks: [{ id: 'w1', type: 'paragraph', text: 'Somewhere between the big plans and the small things, there’s room to think.\n\nStart a note, save an idea, or make a little list for tomorrow. It’s all yours.' }], updatedAt: Date.now(), pinned: true },
  { id: 'weekend', title: 'Weekend, gently planned', blocks: [{ id: 'w2', type: 'paragraph', text: 'A few things I’d love to make time for. No rush.' }], updatedAt: Date.now() - 86400000 },
];
const initialTasks: Task[] = [
  { id: 't1', title: 'Pick up a few things for dinner', dueAt: new Date(new Date().setHours(18, 0, 0, 0)).getTime(), done: false },
  { id: 't2', title: 'Send the project notes', dueAt: new Date(Date.now() + 86400000).setHours(10, 0, 0, 0), done: false },
  { id: 't3', title: 'Water the plants', done: true },
];

function Icon({ name, size = 19, color = COLORS.ink }: { name: React.ComponentProps<typeof Feather>['name']; size?: number; color?: string }) {
  return <Feather name={name} size={size} color={color} />;
}
function relativeDate(time: number) {
  const d = new Date(time), today = new Date();
  if (d.toDateString() === today.toDateString()) return `Today · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>('All');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Note | null>(null);
  const [taskModal, setTaskModal] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState<'Today' | 'Tomorrow' | 'None'>('Tomorrow');
  const [insertModal, setInsertModal] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<'login' | 'signup'>('signup');
  const [accountName, setAccountName] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE) ?? await AsyncStorage.getItem(LEGACY_STORAGE);
        if (raw) {
          const data = JSON.parse(raw);
          setNotes(data.notes ?? initialNotes);
          setTasks(data.tasks ?? initialTasks);
          await AsyncStorage.setItem(STORAGE, raw);
          await AsyncStorage.removeItem(LEGACY_STORAGE);
        }
        if (Platform.OS !== 'web') {
          await Notifications.setNotificationChannelAsync('tasks', { name: 'Task reminders', importance: Notifications.AndroidImportance.DEFAULT });
        }
      } catch { /* App remains usable with local defaults. */ }
      setLoaded(true);
    })();
  }, []);
  useEffect(() => { if (loaded) AsyncStorage.setItem(STORAGE, JSON.stringify({ notes, tasks })).catch(() => { }); }, [notes, tasks, loaded]);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setAuthUser(data.session?.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setAuthUser(session?.user ?? null));
    const finishRedirect = async (url: string) => {
      const parsed = new URL(url);
      const code = parsed.searchParams.get('code');
      if (code) await supabase.auth.exchangeCodeForSession(code);
      else {
        const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        const accessToken = hash.get('access_token');
        const refreshToken = hash.get('refresh_token');
        if (accessToken && refreshToken) await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      }
    };
    Linking.getInitialURL().then(url => url && finishRedirect(url)).catch(() => { });
    const linkSubscription = Linking.addEventListener('url', ({ url }) => finishRedirect(url).catch(() => { }));
    return () => { subscription.unsubscribe(); linkSubscription.remove(); };
  }, []);

  const visibleNotes = useMemo(() => notes.filter(n => `${n.title} ${n.blocks.map(b => b.text ?? '').join(' ')}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt), [notes, query]);
  const visibleTasks = useMemo(() => tasks.filter(t => t.title.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(a.done) - Number(b.done) || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity)), [tasks, query]);
  const openNewNote = () => setEditing({ id: uid(), title: '', blocks: [{ id: uid(), type: 'paragraph', text: '' }], updatedAt: Date.now() });
  const saveNote = (note: Note) => {
    if (!note.title.trim() && !note.blocks.some(b => b.text?.trim() || b.uri || b.type === 'table' || b.type === 'graph')) return setEditing(null);
    const saved = { ...note, title: note.title.trim() || 'Untitled', updatedAt: Date.now() };
    setNotes(prev => prev.some(n => n.id === saved.id) ? prev.map(n => n.id === saved.id ? saved : n) : [saved, ...prev]);
    setEditing(null);
  };
  const addTask = async () => {
    const title = taskTitle.trim(); if (!title) return;
    let dueAt: number | undefined;
    if (taskDue !== 'None') { const due = new Date(); due.setDate(due.getDate() + (taskDue === 'Tomorrow' ? 1 : 0)); due.setHours(9, 0, 0, 0); if (due.getTime() <= Date.now()) due.setTime(Date.now() + 60000); dueAt = due.getTime(); }
    let notificationId: string | undefined;
    if (dueAt && Platform.OS !== 'web') try {
      const permission = await Notifications.requestPermissionsAsync();
      if (permission.granted) notificationId = await Notifications.scheduleNotificationAsync({ content: { title: 'A little reminder', body: title, sound: true }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: dueAt } });
      else Alert.alert('Notifications are off', 'Your task is saved. Turn on notifications in Settings if you’d like a deadline reminder.');
    } catch { Alert.alert('Reminder unavailable', 'Your task is saved, but a notification could not be scheduled. Check notification permissions in Settings.'); }
    setTasks(prev => [{ id: uid(), title, dueAt, done: false, notificationId }, ...prev]); setTaskTitle(''); setTaskModal(false); setTaskDue('Tomorrow');
  };
  const toggleTask = async (task: Task) => {
    if (!task.done && task.notificationId && Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(task.notificationId).catch(() => { });
    if (task.done && task.dueAt && task.dueAt > Date.now() && Platform.OS !== 'web') try { const notificationId = await Notifications.scheduleNotificationAsync({ content: { title: 'A little reminder', body: task.title, sound: true }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: task.dueAt } }); setTasks(prev => prev.map(t => t.id === task.id ? { ...t, done: false, notificationId } : t)); return; } catch { /* Completion still updates. */ }
    setTasks(prev => prev.map(t => t.id === task.id ? { ...t, done: !t.done } : t));
  };
  const updateBlock = (id: string, text: string) => setEditing(n => n && ({ ...n, blocks: n.blocks.map(b => b.id === id ? { ...b, text } : b) }));
  const addBlock = async (type: Block['type']) => {
    setInsertModal(false);
    if (type === 'image') {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (result.canceled || !result.assets[0]) return;
      setEditing(n => n && ({ ...n, blocks: [...n.blocks, { id: uid(), type: 'image', uri: result.assets[0].uri }] })); return;
    }
    const block: Block = type === 'table' ? { id: uid(), type, rows: [['Topic', 'Notes'], ['Idea', 'Add a thought'], ['Next step', '']] } : type === 'graph' ? { id: uid(), type, values: [24, 42, 33, 62, 48, 78] } : { id: uid(), type, text: '' };
    setEditing(n => n && ({ ...n, blocks: [...n.blocks, block] }));
  };
  const updateCell = (blockId: string, row: number, col: number, value: string) => setEditing(n => n && ({ ...n, blocks: n.blocks.map(b => b.id === blockId ? { ...b, rows: b.rows?.map((r, i) => i === row ? r.map((c, j) => j === col ? value : c) : r) } : b) }));
  const submitAccount = async () => {
    if (!supabase) { setAuthMessage('Connect a Supabase project first by adding its URL and publishable key to .env.'); return; }
    if (!accountEmail.trim() || !accountPassword) { setAuthMessage('Enter your email and password to continue.'); return; }
    if (accountMode === 'signup' && !accountName.trim()) { setAuthMessage('Add your name to create your account.'); return; }
    setAuthBusy(true); setAuthMessage('');
    try {
      if (accountMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: accountEmail.trim(), password: accountPassword, options: { data: { full_name: accountName.trim() }, emailRedirectTo: Linking.createURL('auth/callback') } });
        if (error) throw error;
        setAuthMessage(data.session ? 'Your Notica account is ready.' : 'Check your email to confirm your new account.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: accountEmail.trim(), password: accountPassword });
        if (error) throw error;
        setAuthMessage('You’re signed in. Welcome back.');
      }
    } catch (error) { setAuthMessage(error instanceof Error ? error.message : 'Could not complete sign-in. Please try again.'); }
    finally { setAuthBusy(false); }
  };
  const signInWithGoogle = async () => {
    if (!supabase) { setAuthMessage('Connect a Supabase project first by adding its URL and publishable key to .env.'); return; }
    setAuthBusy(true); setAuthMessage('');
    try {
      const redirectTo = Linking.createURL('auth/callback');
      const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
      if (error) throw error;
      if (!data.url) throw new Error('Google sign-in could not be opened.');
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'success') {
        const parsed = new URL(result.url);
        const code = parsed.searchParams.get('code');
        if (code) { const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code); if (exchangeError) throw exchangeError; }
      }
    } catch (error) { setAuthMessage(error instanceof Error ? error.message : 'Google sign-in could not be completed.'); }
    finally { setAuthBusy(false); }
  };
  const signOut = async () => { if (!supabase) return; const { error } = await supabase.auth.signOut(); setAuthMessage(error?.message ?? 'You’ve signed out.'); };

  return <SafeAreaProvider><SafeAreaView style={s.safe} edges={['top']}><StatusBar barStyle="dark-content" backgroundColor={COLORS.bg} />
    {editing ? <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.editorTop}><Pressable style={s.iconButton} onPress={() => saveNote(editing)}><Icon name="chevron-left" size={23} /></Pressable><Text style={s.savedText}>Saved to your space</Text><Pressable style={s.iconButton} onPress={() => setInsertModal(true)}><Icon name="plus" size={20} /></Pressable></View>
      <ScrollView contentContainerStyle={s.editorContent} keyboardShouldPersistTaps="handled"><TextInput value={editing.title} onChangeText={title => setEditing(n => n && ({ ...n, title }))} placeholder="Give this note a title" placeholderTextColor={COLORS.muted} style={s.titleInput} multiline />
        {editing.blocks.map(block => <View key={block.id} style={s.block}>{block.type === 'paragraph' ? <TextInput value={block.text} onChangeText={v => updateBlock(block.id, v)} placeholder="Start wherever you are…" placeholderTextColor="#AEACA4" style={s.bodyInput} multiline textAlignVertical="top" /> : null}
          {block.type === 'image' && block.uri ? <Image source={{ uri: block.uri }} style={s.noteImage} resizeMode="cover" /> : null}
          {block.type === 'table' ? <View><Text style={s.blockLabel}>TABLE · TAP A CELL TO EDIT</Text><View style={s.table}>{block.rows?.map((row, ri) => <View key={ri} style={s.tableRow}>{row.map((cell, ci) => <TextInput key={ci} value={cell} onChangeText={v => updateCell(block.id, ri, ci, v)} style={[s.tableCell, ri === 0 && s.tableHeaderCell]} placeholder="—" placeholderTextColor={COLORS.muted} />)}</View>)}</View><Pressable onPress={() => setEditing(n => n && ({ ...n, blocks: n.blocks.map(b => b.id === block.id && b.rows ? { ...b, rows: [...b.rows, Array(b.rows[0]?.length ?? 2).fill('')] } : b) }))} style={s.addRow}><Icon name="plus" size={13} color={COLORS.green} /><Text style={s.addRowText}>Add a row</Text></Pressable></View> : null}
          {block.type === 'graph' ? <View><Text style={s.blockLabel}>A LITTLE TREND</Text><View style={s.graphCard}><Svg width="100%" height="160" viewBox="0 0 320 160"><Line x1="22" y1="130" x2="306" y2="130" stroke={COLORS.line} strokeWidth="1" />{[1, 2, 3].map(i => <Line key={i} x1="22" y1={30 + i * 25} x2="306" y2={30 + i * 25} stroke={COLORS.line} strokeWidth="1" strokeDasharray="3 5" />)}<Polyline points={(block.values ?? []).map((v, i, arr) => `${30 + i * (270 / Math.max(arr.length - 1, 1))},${125 - v}`).join(' ')} fill="none" stroke={COLORS.green} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{(block.values ?? []).map((v, i, arr) => <Circle key={i} cx={30 + i * (270 / Math.max(arr.length - 1, 1))} cy={125 - v} r="4" fill={COLORS.green} />)}{['M', 'T', 'W', 'T', 'F', 'S'].map((v, i) => <SvgText key={i} x={30 + i * 54} y="151" fill={COLORS.secondary} fontSize="10" textAnchor="middle">{v}</SvgText>)}</Svg><Text style={s.graphCaption}>Your week, at a glance</Text></View></View> : null}</View>)}
        <Pressable onPress={() => setInsertModal(true)} style={s.insertButton}><Icon name="plus" size={15} color={COLORS.secondary} /><Text style={s.insertText}>Add to your note</Text></Pressable>
      </ScrollView>
      <Modal transparent animationType="slide" visible={insertModal} onRequestClose={() => setInsertModal(false)}><Pressable style={s.modalShade} onPress={() => setInsertModal(false)}><Pressable style={[s.sheet, { paddingBottom: 34 }]} onPress={e => e.stopPropagation()}><View style={s.sheetHandle} /><Text style={s.sheetTitle}>Add a little something</Text><Text style={s.sheetSub}>Make this note your own.</Text>{([['image', 'Image', 'Add a photo from your library'], ['table', 'Table', 'Organize details in rows'], ['graph', 'Graph', 'A simple visual for your ideas']] as const).map(([type, label, sub]) => <Pressable key={type} style={s.insertRow} onPress={() => addBlock(type)}><View style={s.insertIcon}><Icon name={type === 'image' ? 'image' : type === 'table' ? 'grid' : 'bar-chart-2'} size={18} color={COLORS.green} /></View><View><Text style={s.insertLabel}>{label}</Text><Text style={s.insertSub}>{sub}</Text></View><Icon name="chevron-right" size={17} color={COLORS.muted} /></Pressable>)}</Pressable></Pressable></Modal>
    </KeyboardAvoidingView> : <>
      <View style={s.header}><View style={s.brand}><View style={s.brandIcon}><Icon name="feather" size={17} color={COLORS.green} /></View><Text style={s.brandName}>Notica</Text></View><Pressable style={s.profileButton} accessibilityLabel="Open profile" onPress={() => { setProfileOpen(true); setAuthMessage(''); }}><Text style={s.profileInitial}>{authUser?.user_metadata?.full_name?.[0]?.toUpperCase() ?? 'A'}</Text></Pressable></View>
      <ScrollView contentContainerStyle={s.homeContent} keyboardShouldPersistTaps="handled">
        <Text style={s.eyebrow}>YOUR QUIET CORNER</Text><Text style={s.greeting}>A little room{'\n'}to think.</Text><Text style={s.greetingSub}>Good to see you. What’s on your mind?</Text>
        <View style={s.searchBox}><Icon name="search" size={17} color={COLORS.secondary} /><TextInput value={query} onChangeText={setQuery} placeholder="Find a thought or a task..." placeholderTextColor={COLORS.muted} style={s.searchInput} returnKeyType="search" />{query ? <Pressable onPress={() => setQuery('')}><Icon name="x-circle" size={16} color={COLORS.secondary} /></Pressable> : null}</View>
        <View style={s.filterRow}>{(['All', 'Notes', 'Tasks'] as Filter[]).map(f => <Pressable key={f} onPress={() => setFilter(f)} style={[s.filterChip, filter === f && s.filterActive]}><Text style={[s.filterText, filter === f && s.filterTextActive]}>{f}{f === 'Tasks' ? ` · ${tasks.filter(t => !t.done).length}` : ''}</Text></Pressable>)}</View>
        {filter !== 'Notes' ? <View style={s.section}><View style={s.sectionHead}><View><Text style={s.sectionTitle}>On your list</Text><Text style={s.sectionHint}>One thing at a time.</Text></View><Pressable onPress={() => setTaskModal(true)} style={s.addSmall}><Icon name="plus" size={15} color={COLORS.green} /><Text style={s.addSmallText}>New task</Text></Pressable></View>
          <View style={s.taskCard}>{visibleTasks.length ? visibleTasks.map((task, i) => <View key={task.id} style={[s.taskRow, i > 0 && s.rowDivider]}><Pressable onPress={() => toggleTask(task)} hitSlop={8} style={[s.checkbox, task.done && s.checkboxDone]}>{task.done ? <Icon name="check" size={12} color="#fff" /> : null}</Pressable><View style={s.taskInfo}><Text style={[s.taskName, task.done && s.taskDone]}>{task.title}</Text>{task.dueAt && !task.done ? <View style={s.dueRow}><Icon name="bell" size={11} color={COLORS.green} /><Text style={s.dueText}>{relativeDate(task.dueAt)}</Text></View> : null}</View><Pressable onPress={() => Alert.alert('Remove task?', task.title, [{ text: 'Keep', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => { if (task.notificationId && Platform.OS !== 'web') Notifications.cancelScheduledNotificationAsync(task.notificationId).catch(() => { }); setTasks(prev => prev.filter(t => t.id !== task.id)); } }])} hitSlop={8} style={s.taskMore}><Icon name="more-horizontal" size={18} color={COLORS.muted} /></Pressable></View>) : <Text style={s.emptyText}>A clear list is a lovely thing.</Text>}</View>
        </View> : null}
        {filter !== 'Tasks' ? <View style={s.section}><View style={s.sectionHead}><View><Text style={s.sectionTitle}>Your notes</Text><Text style={s.sectionHint}>Little thoughts, kept safe.</Text></View><Pressable onPress={openNewNote} style={s.addSmall}><Icon name="plus" size={15} color={COLORS.green} /><Text style={s.addSmallText}>New note</Text></Pressable></View>
          {visibleNotes.length ? <View style={s.noteGrid}>{visibleNotes.map((note, i) => <Pressable key={note.id} onPress={() => setEditing(note)} style={[s.noteCard, { backgroundColor: i % 3 === 0 ? COLORS.pale : i % 3 === 1 ? COLORS.peach : COLORS.yellow }]}><View style={s.noteCardTop}><Icon name={note.pinned ? 'bookmark' : 'file-text'} size={15} color={COLORS.green} />{note.pinned ? <Text style={s.pinnedLabel}>KEPT CLOSE</Text> : null}</View><Text style={s.noteTitle} numberOfLines={2}>{note.title || 'Untitled'}</Text><Text style={s.noteExcerpt} numberOfLines={2}>{note.blocks.find(b => b.text)?.text || 'A space for something new.'}</Text><View style={s.noteFoot}><Text style={s.noteDate}>{new Date(note.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</Text><Icon name="arrow-up-right" size={14} color={COLORS.green} /></View></Pressable>)}</View> : <View style={s.emptyNotes}><Icon name="feather" size={20} color={COLORS.muted} /><Text style={s.emptyText}>No notes here just yet.</Text></View>}
        </View> : null}
        <View style={{ height: 100 }} />
      </ScrollView>
      <View style={s.bottomBar}><Pressable onPress={() => setFilter('All')} style={s.navItem}><Icon name="home" size={19} color={COLORS.green} /><Text style={s.navActive}>Home</Text></Pressable><Pressable onPress={() => { setFilter('Notes'); openNewNote(); }} style={s.centerFab}><Icon name="plus" size={22} color="#fff" /></Pressable><Pressable onPress={() => { setFilter('Tasks'); setTaskModal(true); }} style={s.navItem}><Icon name="check-square" size={19} color={COLORS.secondary} /><Text style={s.navLabel}>Tasks</Text></Pressable></View>
      <Modal transparent animationType="slide" visible={taskModal} onRequestClose={() => setTaskModal(false)}><Pressable style={s.modalShade} onPress={() => setTaskModal(false)}><Pressable style={[s.sheet, { paddingBottom: 34 }]} onPress={e => e.stopPropagation()}><View style={s.sheetHandle} /><Text style={s.sheetTitle}>Make a little plan</Text><Text style={s.sheetSub}>One thing you’d like to get done.</Text><TextInput value={taskTitle} onChangeText={setTaskTitle} placeholder="What needs doing?" placeholderTextColor={COLORS.muted} style={s.taskInput} autoFocus returnKeyType="done" onSubmitEditing={addTask} /><Text style={s.dueLabel}>REMIND ME</Text><View style={s.dueOptions}>{(['Today', 'Tomorrow', 'None'] as const).map(d => <Pressable key={d} onPress={() => setTaskDue(d)} style={[s.dueOption, taskDue === d && s.dueOptionActive]}><Icon name={d === 'None' ? 'bell-off' : 'bell'} size={14} color={taskDue === d ? COLORS.green : COLORS.secondary} /><Text style={[s.dueOptionText, taskDue === d && s.dueOptionTextActive]}>{d}</Text></Pressable>)}</View><Pressable onPress={addTask} style={s.saveTaskButton}><Text style={s.saveTaskText}>Add to my list</Text><Icon name="arrow-right" size={16} color="#fff" /></Pressable></Pressable></Pressable></Modal>
      <Modal visible={profileOpen} animationType="slide" onRequestClose={() => setProfileOpen(false)}>
        <SafeAreaView style={s.profileSafe} edges={['top', 'bottom']}>
          <View style={s.profileHeader}><Pressable onPress={() => setProfileOpen(false)} style={s.iconButton}><Icon name="chevron-left" size={23} /></Pressable><Text style={s.profileHeaderTitle}>Your profile</Text><View style={{ width: 37 }} /></View>
          <ScrollView contentContainerStyle={s.profileContent} keyboardShouldPersistTaps="handled">
            <View style={s.profileHero}><View style={s.profileAvatar}><Text style={s.profileAvatarText}>{authUser?.user_metadata?.full_name?.[0]?.toUpperCase() ?? 'N'}</Text></View><Text style={s.profileTitle}>{authUser ? authUser.user_metadata?.full_name || 'Welcome to Notica' : 'A space that’s yours.'}</Text><Text style={s.profileSubtitle}>{authUser?.email ?? 'Sign in to keep your account close.'}</Text></View>
            {authUser ? <View style={s.accountCard}><View style={s.accountStatus}><View style={s.accountStatusDot} /><Text style={s.accountStatusText}>ACCOUNT CONNECTED</Text></View><Text style={s.accountInfoLabel}>SIGNED IN AS</Text><Text style={s.accountEmail}>{authUser.email}</Text><Pressable onPress={signOut} style={s.signOutButton}><Icon name="log-out" size={15} color={COLORS.green} /><Text style={s.signOutText}>Sign out</Text></Pressable></View> : <>
              <Pressable onPress={signInWithGoogle} disabled={authBusy} style={s.googleButton}>{authBusy ? <ActivityIndicator size="small" color={COLORS.ink} /> : <Text style={s.googleG}>G</Text>}<Text style={s.googleButtonText}>Continue with Google</Text></Pressable>
              <View style={s.orRow}><View style={s.orLine} /><Text style={s.orText}>OR WITH EMAIL</Text><View style={s.orLine} /></View>
              <View style={s.accountTabs}><Pressable onPress={() => { setAccountMode('signup'); setAuthMessage(''); }} style={[s.accountTab, accountMode === 'signup' && s.accountTabActive]}><Text style={[s.accountTabText, accountMode === 'signup' && s.accountTabTextActive]}>Create account</Text></Pressable><Pressable onPress={() => { setAccountMode('login'); setAuthMessage(''); }} style={[s.accountTab, accountMode === 'login' && s.accountTabActive]}><Text style={[s.accountTabText, accountMode === 'login' && s.accountTabTextActive]}>Log in</Text></Pressable></View>
              {accountMode === 'signup' ? <><Text style={s.inputLabel}>YOUR NAME</Text><TextInput value={accountName} onChangeText={setAccountName} placeholder="How should we call you?" placeholderTextColor={COLORS.muted} style={s.accountInput} autoCapitalize="words" returnKeyType="next" /></> : null}
              <Text style={s.inputLabel}>EMAIL ADDRESS</Text><TextInput value={accountEmail} onChangeText={setAccountEmail} placeholder="you@example.com" placeholderTextColor={COLORS.muted} style={s.accountInput} autoCapitalize="none" keyboardType="email-address" textContentType="emailAddress" returnKeyType="next" />
              <Text style={s.inputLabel}>PASSWORD</Text><TextInput value={accountPassword} onChangeText={setAccountPassword} placeholder="At least 6 characters" placeholderTextColor={COLORS.muted} style={s.accountInput} secureTextEntry textContentType={accountMode === 'signup' ? 'newPassword' : 'password'} returnKeyType="done" onSubmitEditing={submitAccount} />
              {authMessage ? <Text style={s.authMessage}>{authMessage}</Text> : null}
              <Pressable onPress={submitAccount} disabled={authBusy} style={[s.saveTaskButton, s.accountSubmit]}>{authBusy ? <ActivityIndicator size="small" color="#fff" /> : <><Text style={s.saveTaskText}>{accountMode === 'signup' ? 'Create my account' : 'Log in to Notica'}</Text><Icon name="arrow-right" size={16} color="#fff" /></>}</Pressable>
              <Text style={s.authFootnote}>Your notes stay on this device. Your Notica account helps you sign in.</Text>
            </>}
            {!supabase ? <View style={s.setupNotice}><Icon name="info" size={15} color={COLORS.green} /><Text style={s.setupNoticeText}>Account setup needs a Supabase project. Add the project URL and publishable key to your .env file.</Text></View> : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>}
  </SafeAreaView></SafeAreaProvider>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg }, fill: { flex: 1 }, header: { height: 57, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: 'rgba(234,232,225,0.7)' }, brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, brandIcon: { width: 29, height: 29, backgroundColor: COLORS.pale, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, brandName: { color: COLORS.ink, fontSize: 19, letterSpacing: -0.8, fontWeight: '600' }, profileButton: { width: 31, height: 31, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9E4D8' }, profileInitial: { color: COLORS.ink, fontSize: 13, fontWeight: '600' }, homeContent: { paddingHorizontal: 24, paddingTop: 32 }, eyebrow: { fontSize: 9, letterSpacing: 2.1, color: COLORS.green, fontWeight: '700', marginBottom: 13 }, greeting: { fontSize: 39, letterSpacing: -1.9, lineHeight: 43, color: COLORS.ink, fontWeight: '500' }, greetingSub: { fontSize: 13, color: COLORS.secondary, marginTop: 10, marginBottom: 23 }, searchBox: { height: 46, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.68)', paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 }, searchInput: { flex: 1, color: COLORS.ink, fontSize: 12 }, filterRow: { flexDirection: 'row', gap: 8, marginTop: 15 }, filterChip: { paddingHorizontal: 15, paddingVertical: 8, borderRadius: 30, backgroundColor: '#EFEEE9' }, filterActive: { backgroundColor: COLORS.green }, filterText: { color: COLORS.secondary, fontSize: 11, fontWeight: '500' }, filterTextActive: { color: '#fff' }, section: { marginTop: 29 }, sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }, sectionTitle: { fontSize: 18, letterSpacing: -0.5, fontWeight: '600', color: COLORS.ink }, sectionHint: { marginTop: 3, color: COLORS.secondary, fontSize: 11 }, addSmall: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, backgroundColor: COLORS.pale, borderRadius: 9 }, addSmallText: { color: COLORS.green, fontSize: 10, fontWeight: '600' }, taskCard: { borderRadius: 14, backgroundColor: COLORS.card, paddingHorizontal: 15, borderWidth: 1, borderColor: 'rgba(234,232,225,0.8)' }, taskRow: { minHeight: 53, flexDirection: 'row', alignItems: 'center', gap: 11 }, rowDivider: { borderTopWidth: 1, borderColor: '#F0EFEA' }, checkbox: { width: 17, height: 17, borderWidth: 1.4, borderColor: '#CFCEC6', borderRadius: 6, alignItems: 'center', justifyContent: 'center' }, checkboxDone: { backgroundColor: COLORS.green, borderColor: COLORS.green }, taskInfo: { flex: 1, paddingVertical: 10 }, taskName: { color: COLORS.ink, fontSize: 11, fontWeight: '500' }, taskDone: { color: COLORS.muted, textDecorationLine: 'line-through' }, dueRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 }, dueText: { fontSize: 9, color: COLORS.green }, taskMore: { padding: 6 }, emptyText: { paddingVertical: 19, color: COLORS.secondary, fontSize: 12 }, noteGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, noteCard: { width: '48%', minHeight: 149, borderRadius: 14, padding: 13, justifyContent: 'space-between' }, noteCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pinnedLabel: { fontSize: 7, letterSpacing: 1.2, color: COLORS.green, fontWeight: '700' }, noteTitle: { fontSize: 14, lineHeight: 18, fontWeight: '600', letterSpacing: -0.25, color: COLORS.ink, marginTop: 13 }, noteExcerpt: { marginTop: 5, fontSize: 10, lineHeight: 15, color: '#6F6D65' }, noteFoot: { borderTopWidth: 1, borderColor: 'rgba(80,90,70,0.12)', marginTop: 12, paddingTop: 9, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, noteDate: { color: '#85847B', fontSize: 9 }, emptyNotes: { minHeight: 85, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.6)', gap: 7 }, bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 69, backgroundColor: 'rgba(250,249,246,0.98)', borderTopWidth: 1, borderColor: COLORS.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingBottom: 5 }, navItem: { width: 70, alignItems: 'center', gap: 4 }, navLabel: { color: COLORS.secondary, fontSize: 9 }, navActive: { color: COLORS.green, fontWeight: '600', fontSize: 9 }, centerFab: { width: 43, height: 43, borderRadius: 15, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center', marginTop: -22, shadowColor: COLORS.green, shadowOpacity: 0.18, shadowRadius: 7, elevation: 4 }, editorTop: { height: 56, paddingHorizontal: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderColor: COLORS.line }, iconButton: { width: 37, height: 37, alignItems: 'center', justifyContent: 'center' }, savedText: { color: COLORS.secondary, fontSize: 10 }, editorContent: { paddingHorizontal: 23, paddingTop: 28, paddingBottom: 85 }, titleInput: { fontSize: 29, lineHeight: 36, fontWeight: '600', letterSpacing: -1, color: COLORS.ink, minHeight: 43, padding: 0, marginBottom: 20 }, bodyInput: { fontSize: 15, color: '#55544D', lineHeight: 25, minHeight: 170, padding: 0 }, block: { marginBottom: 20 }, noteImage: { width: '100%', height: 220, borderRadius: 12, backgroundColor: COLORS.line }, blockLabel: { fontSize: 9, letterSpacing: 1.5, fontWeight: '700', color: COLORS.secondary, marginBottom: 9 }, table: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, overflow: 'hidden', backgroundColor: COLORS.card }, tableRow: { flexDirection: 'row' }, tableCell: { flex: 1, minHeight: 42, paddingHorizontal: 10, paddingVertical: 9, fontSize: 11, color: COLORS.ink, borderRightWidth: 1, borderBottomWidth: 1, borderColor: COLORS.line }, tableHeaderCell: { backgroundColor: '#F2F1EC', fontWeight: '600' }, addRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 9 }, addRowText: { color: COLORS.green, fontSize: 11 }, graphCard: { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 8 }, graphCaption: { color: COLORS.secondary, fontSize: 10, textAlign: 'center', marginBottom: 5 }, insertButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 12, height: 35, borderRadius: 10, borderColor: COLORS.line, borderWidth: 1 }, insertText: { color: COLORS.secondary, fontSize: 11 }, modalShade: { flex: 1, backgroundColor: 'rgba(27,29,25,0.27)', justifyContent: 'flex-end' }, sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 25, borderTopRightRadius: 25, paddingHorizontal: 23, paddingTop: 12 }, sheetHandle: { alignSelf: 'center', width: 34, height: 4, borderRadius: 4, backgroundColor: '#D8D6CF', marginBottom: 20 }, sheetTitle: { fontSize: 22, fontWeight: '600', letterSpacing: -0.7, color: COLORS.ink }, sheetSub: { fontSize: 12, color: COLORS.secondary, marginTop: 5, marginBottom: 20 }, taskInput: { height: 49, borderRadius: 11, paddingHorizontal: 13, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, fontSize: 13, color: COLORS.ink }, dueLabel: { marginTop: 20, marginBottom: 9, fontSize: 9, letterSpacing: 1.5, color: COLORS.secondary, fontWeight: '700' }, dueOptions: { flexDirection: 'row', gap: 8 }, dueOption: { height: 37, flex: 1, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line }, dueOptionActive: { backgroundColor: COLORS.pale, borderColor: '#CAD5C9' }, dueOptionText: { fontSize: 11, color: COLORS.secondary }, dueOptionTextActive: { color: COLORS.green, fontWeight: '600' }, saveTaskButton: { height: 48, borderRadius: 12, marginTop: 22, backgroundColor: COLORS.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }, saveTaskText: { fontSize: 12, fontWeight: '600', color: '#fff' }, insertRow: { height: 63, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderColor: COLORS.line }, insertIcon: { width: 36, height: 36, backgroundColor: COLORS.pale, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, insertLabel: { fontSize: 12, fontWeight: '600', color: COLORS.ink }, insertSub: { fontSize: 10, color: COLORS.secondary, marginTop: 3 }, taskMore: { marginLeft: 'auto' },
  profileSafe: { flex: 1, backgroundColor: COLORS.bg }, profileHeader: { height: 56, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: COLORS.line }, profileHeaderTitle: { fontSize: 15, fontWeight: '600', color: COLORS.ink }, profileContent: { paddingHorizontal: 25, paddingTop: 28, paddingBottom: 40 }, profileHero: { alignItems: 'center', marginBottom: 26 }, profileAvatar: { width: 70, height: 70, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.pale, marginBottom: 14 }, profileAvatarText: { color: COLORS.green, fontSize: 28, fontWeight: '600' }, profileTitle: { fontSize: 24, letterSpacing: -0.8, color: COLORS.ink, fontWeight: '600' }, profileSubtitle: { color: COLORS.secondary, fontSize: 12, marginTop: 6 }, googleButton: { height: 49, borderRadius: 12, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }, googleG: { color: '#4285F4', fontSize: 17, fontWeight: '700' }, googleButtonText: { color: COLORS.ink, fontSize: 12, fontWeight: '600' }, orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 22 }, orLine: { flex: 1, height: 1, backgroundColor: COLORS.line }, orText: { color: COLORS.muted, fontSize: 9, letterSpacing: 1.3, fontWeight: '600' }, accountTabs: { flexDirection: 'row', backgroundColor: '#EFEEE9', borderRadius: 10, padding: 3, marginBottom: 20 }, accountTab: { flex: 1, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }, accountTabActive: { backgroundColor: COLORS.card }, accountTabText: { color: COLORS.secondary, fontSize: 11 }, accountTabTextActive: { color: COLORS.ink, fontWeight: '600' }, inputLabel: { color: COLORS.secondary, fontSize: 9, letterSpacing: 1.25, fontWeight: '700', marginBottom: 7, marginTop: 12 }, accountInput: { height: 47, borderRadius: 10, paddingHorizontal: 12, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, color: COLORS.ink, fontSize: 12 }, authMessage: { color: COLORS.green, fontSize: 11, lineHeight: 17, marginTop: 12 }, accountSubmit: { marginTop: 17 }, authFootnote: { textAlign: 'center', color: COLORS.secondary, fontSize: 10, lineHeight: 15, marginTop: 16 }, setupNotice: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', padding: 12, backgroundColor: COLORS.pale, borderRadius: 11, marginTop: 20 }, setupNoticeText: { flex: 1, color: COLORS.green, fontSize: 10, lineHeight: 15 }, accountCard: { backgroundColor: COLORS.card, borderRadius: 14, padding: 17, borderWidth: 1, borderColor: COLORS.line }, accountStatus: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 23 }, accountStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.green }, accountStatusText: { color: COLORS.green, fontSize: 9, letterSpacing: 1.1, fontWeight: '700' }, accountInfoLabel: { color: COLORS.secondary, fontSize: 9, letterSpacing: 1.2, fontWeight: '600' }, accountEmail: { color: COLORS.ink, fontSize: 14, marginTop: 6 }, signOutButton: { marginTop: 22, height: 39, borderRadius: 9, backgroundColor: COLORS.pale, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, signOutText: { color: COLORS.green, fontSize: 11, fontWeight: '600' }
});
