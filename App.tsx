import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable as NativePressable,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  View as NativeView,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { BlurView } from "expo-blur";
import { loadAsync } from "expo-font";
import { actions as richActions, RichEditor, RichToolbar, type RichEditor as RichEditorHandle } from "react-native-pell-rich-editor";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { Feather } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import * as Linking from "expo-linking";
import type { User } from "@supabase/supabase-js";
import { supabase, supabasePublishableKey, supabaseUrl } from "./lib/supabase";

const DarkThemeContext = React.createContext(false);
const useDarkTheme = () => React.useContext(DarkThemeContext);
const PopupBlur = () => {
  const dark = useDarkTheme();
  return <BlurView pointerEvents="none" intensity={42} tint={dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />;
};
const parseColorBrightness = (color: unknown) => {
  if (typeof color !== "string") return null;
  let rgb: number[] | null = null;
  if (/^#[\da-f]{6}$/i.test(color)) rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  else if (/^#[\da-f]{3}$/i.test(color)) rgb = [1, 2, 3].map((i) => parseInt(color[i] + color[i], 16));
  else {
    const match = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (match) rgb = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  return rgb ? (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 : null;
};
const darkSurfaceStyle = (style: unknown) => {
  const flat = StyleSheet.flatten(style as never) as { backgroundColor?: string; borderColor?: string } | undefined;
  const color = flat?.backgroundColor;
  const themed: { backgroundColor?: string; borderColor?: string } = {};
  if (typeof color === "string" && color.toLowerCase() === COLORS.pale.toLowerCase()) {
    themed.backgroundColor = "#35463A";
    themed.borderColor = "#526756";
  } else if (typeof color === "string" && color.toLowerCase() === COLORS.line.toLowerCase()) {
    themed.backgroundColor = "#3E4039";
  } else if (typeof color === "string" && color.toLowerCase() === "#d8d6cf") {
    themed.backgroundColor = "#5A5C54";
  } else if (typeof color === "string") {
    const brightness = parseColorBrightness(color);
    if (brightness !== null && brightness >= 150) themed.backgroundColor = "#252623";
  }
  if (flat?.borderColor && !themed.borderColor) {
    if (flat.borderColor.toLowerCase() === "#cfcec6") themed.borderColor = "#6A6C63";
    else {
      const borderBrightness = parseColorBrightness(flat.borderColor);
      if (borderBrightness === null || borderBrightness >= 150) themed.borderColor = "#42443D";
    }
  }
  return Object.keys(themed).length ? themed : undefined;
};
const darkTextColor = (style: unknown) => {
  const flat = StyleSheet.flatten(style as never) as { color?: string } | undefined;
  const color = flat?.color;
  if (!color) return "#F0EEE6";
  const lower = color.toLowerCase();
  if (lower === "#fff" || lower === "#ffffff" || lower === "white") return "#FFFFFF";
  if (lower === COLORS.green.toLowerCase()) return "#A9D1AE";
  if (lower === COLORS.secondary.toLowerCase() || lower === "#85847b") return "#C4C2B8";
  if (lower === COLORS.muted.toLowerCase()) return "#B5B3A9";
  if (lower === "#6f6d65") return "#C9C7BD";
  if (lower === "#4285f4") return "#7EB0FF";
  if (lower === "#b54747") return "#E58B8B";
  const brightness = parseColorBrightness(color);
  if (brightness !== null && brightness < 160) return "#F0EEE6";
  return color;
};
const Text = (props: React.ComponentProps<typeof NativeText>) => {
  const dark = useDarkTheme();
  return <NativeText {...props} style={[props.style, dark && { color: darkTextColor(props.style) }]} />;
};
const TextInput = (props: React.ComponentProps<typeof NativeTextInput>) => {
  const dark = useDarkTheme();
  return (
    <NativeTextInput
      {...props}
      placeholderTextColor={dark ? "#B0AEA4" : props.placeholderTextColor}
      selectionColor={dark ? "#A9D1AE" : props.selectionColor}
      style={[props.style, dark && { color: "#F0EEE6", backgroundColor: "#252623", borderColor: "#484943" }]}
    />
  );
};
const View = (props: React.ComponentProps<typeof NativeView>) => {
  const dark = useDarkTheme();
  return <NativeView {...props} style={[props.style, dark && darkSurfaceStyle(props.style)]} />;
};
const Pressable = (props: React.ComponentProps<typeof NativePressable>) => {
  const dark = useDarkTheme();
  const style = typeof props.style === "function"
    ? (state: any) => {
        const base = (props.style as (state: any) => unknown)(state);
        return [base, dark && darkSurfaceStyle(base)];
      }
    : [props.style, dark && darkSurfaceStyle(props.style)];
  return <NativePressable {...props} style={style as React.ComponentProps<typeof NativePressable>["style"]} />;
};

WebBrowser.maybeCompleteAuthSession();

type Block = {
  id: string;
  type: "paragraph" | "image" | "table" | "graph" | "checkbox";
  text?: string;
  checked?: boolean;
  heading?: number;
  bold?: boolean;
  italic?: boolean;
  html?: string;
  uri?: string;
  rows?: string[][];
  values?: number[];
};
type Note = {
  id: string;
  title: string;
  blocks: Block[];
  updatedAt: number;
  pinned?: boolean;
  icon?: React.ComponentProps<typeof Feather>["name"];
};
type Task = {
  id: string;
  title: string;
  description?: string;
  subtasks?: { id: string; title: string; done: boolean }[];
  dueAt?: number;
  done: boolean;
  notificationId?: string;
};
type Filter = "All" | "Notes" | "Tasks";
type AppPage = "home" | "pomodoro" | "settings" | "flashcards";
const STORAGE = "@notica/data-v1";
const LEGACY_STORAGE = "@stillnote/data-v1";
const COLORS = {
  bg: "#F7F6F2",
  card: "#FFFFFF",
  ink: "#25251F",
  secondary: "#818078",
  muted: "#A6A49B",
  line: "#EAE8E1",
  green: "#4C6956",
  pale: "#E8EEE8",
  peach: "#F7E9DF",
  yellow: "#F4F0E2",
  blue: "#E8EDF1",
};
const uid = () => Math.random().toString(36).slice(2, 10);
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
const htmlToPlainText = (html: string) => html.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const initialNotes: Note[] = [
  {
    id: "welcome",
    title: "A little space for your thoughts",
    blocks: [
      {
        id: "w1",
        type: "paragraph",
        text: "Somewhere between the big plans and the small things, there’s room to think.\n\nStart a note, save an idea, or make a little list for tomorrow. It’s all yours.",
      },
    ],
    updatedAt: Date.now(),
    pinned: true,
  },
  {
    id: "weekend",
    title: "Weekend, gently planned",
    blocks: [
      {
        id: "w2",
        type: "paragraph",
        text: "A few things I’d love to make time for. No rush.",
      },
    ],
    updatedAt: Date.now() - 86400000,
  },
];
const initialTasks: Task[] = [
  {
    id: "t1",
    title: "Pick up a few things for dinner",
    dueAt: new Date(new Date().setHours(18, 0, 0, 0)).getTime(),
    done: false,
  },
  {
    id: "t2",
    title: "Send the project notes",
    dueAt: new Date(Date.now() + 86400000).setHours(10, 0, 0, 0),
    done: false,
  },
  { id: "t3", title: "Water the plants", done: true },
];

function Icon({
  name,
  size = 19,
  color = COLORS.ink,
}: {
  name: React.ComponentProps<typeof Feather>["name"];
  size?: number;
  color?: string;
}) {
  const dark = useDarkTheme();
  const iconColor = !dark
    ? color
    : color === COLORS.green
      ? "#A9D1AE"
      : color === COLORS.secondary
        ? "#C4C2B8"
        : color === COLORS.muted
          ? "#B5B3A9"
          : color === "#B54747"
            ? "#E58B8B"
            : color === COLORS.ink
              ? "#F0EEE6"
              : color;
  return <Feather name={name} size={size} color={iconColor} />;
}
function relativeDate(time: number) {
  const d = new Date(time),
    today = new Date();
  if (d.toDateString() === today.toDateString())
    return `Today · ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString())
    return `Tomorrow · ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return (
    d.toLocaleDateString([], { month: "short", day: "numeric" }) +
    " · " +
    d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  );
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>(initialNotes);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Note | null>(null);
  const [activeNoteBlockId, setActiveNoteBlockId] = useState<string | null>(null);
  const activeRichEditor = useRef<RichEditorHandle | null>(null);
  const richEditorRefs = useRef<Record<string, RichEditorHandle>>({});
  const [taskModal, setTaskModal] = useState(false);
  const [openTaskMenuId, setOpenTaskMenuId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState<"Today" | "Tomorrow" | "None">(
    "Tomorrow",
  );
  const [insertModal, setInsertModal] = useState(false);
  const [noteMenuOpen, setNoteMenuOpen] = useState(false);
  const [noteActionTarget, setNoteActionTarget] = useState<Note | null>(null);
  const [confirmingNoteDelete, setConfirmingNoteDelete] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<"login" | "signup">("signup");
  const [accountName, setAccountName] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [page, setPage] = useState<AppPage>("home");
  const [darkMode, setDarkMode] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [breakMinutes, setBreakMinutes] = useState(5);
  const [timerSeconds, setTimerSeconds] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerBreak, setTimerBreak] = useState(false);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [taskDescription, setTaskDescription] = useState("");
  const [taskSubtasks, setTaskSubtasks] = useState("");
  const [taskDeadline, setTaskDeadline] = useState("");
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [pressDuration, setPressDuration] = useState(300);
  const [transitionOpacity] = useState(() => new Animated.Value(1));
  const [flashcards, setFlashcards] = useState<
    { front: string; back: string }[]
  >([]);
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardMenuOpen, setFlashcardMenuOpen] = useState(false);
  const [editingFlashcardIndex, setEditingFlashcardIndex] = useState<number | null>(null);
  const [subheaderText, setSubheaderText] = useState("");
  const [flashcardFront, setFlashcardFront] = useState("");
  const [flashcardBack, setFlashcardBack] = useState("");
  const [documentName, setDocumentName] = useState("");
  const [documentText, setDocumentText] = useState("");
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [documentActionsOpen, setDocumentActionsOpen] = useState(false);
  const [customFont, setCustomFont] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const raw =
          (await AsyncStorage.getItem(STORAGE)) ??
          (await AsyncStorage.getItem(LEGACY_STORAGE));
        if (raw) {
          const data = JSON.parse(raw);
          setNotes(data.notes ?? initialNotes);
          setTasks(data.tasks ?? initialTasks);
          await AsyncStorage.setItem(STORAGE, raw);
          await AsyncStorage.removeItem(LEGACY_STORAGE);
        }
        if (Platform.OS !== "web") {
          await Notifications.setNotificationChannelAsync("tasks", {
            name: "Task reminders",
            importance: Notifications.AndroidImportance.DEFAULT,
          });
        }
      } catch {
        /* App remains usable with local defaults. */
      }
      setLoaded(true);
    })();
  }, []);
  useEffect(() => {
    if (loaded)
      AsyncStorage.setItem(STORAGE, JSON.stringify({ notes, tasks })).catch(
        () => {},
      );
  }, [notes, tasks, loaded]);
  useEffect(() => {
    AsyncStorage.getItem("@notica/preferences-v1")
      .then((raw) => {
        if (raw) {
          const p = JSON.parse(raw);
          setDarkMode(Boolean(p.darkMode));
          setFontScale(p.fontScale ?? 1);
          setFocusMinutes(p.focusMinutes ?? 25);
          setBreakMinutes(p.breakMinutes ?? 5);
          setTimerSeconds((p.focusMinutes ?? 25) * 60);
          setAnimationsEnabled(p.animationsEnabled ?? true);
          setPressDuration(p.pressDuration ?? 300);
        }
      })
      .catch(() => {})
      .finally(() => setPreferencesLoaded(true));
    AsyncStorage.getItem("@notica/flashcards-v1")
      .then((raw) => raw && setFlashcards(JSON.parse(raw)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (preferencesLoaded)
      AsyncStorage.setItem(
        "@notica/preferences-v1",
        JSON.stringify({
          darkMode,
          fontScale,
          focusMinutes,
          breakMinutes,
          animationsEnabled,
          pressDuration,
        }),
      ).catch(() => {});
  }, [
    darkMode,
    fontScale,
    focusMinutes,
    breakMinutes,
    animationsEnabled,
    pressDuration,
    preferencesLoaded,
  ]);
  useEffect(() => {
    AsyncStorage.setItem(
      "@notica/flashcards-v1",
      JSON.stringify(flashcards),
    ).catch(() => {});
  }, [flashcards]);
  useEffect(() => {
    if (!animationsEnabled) {
      transitionOpacity.setValue(1);
      return;
    }
    transitionOpacity.setValue(0.94);
    Animated.timing(transitionOpacity, {
      toValue: 1,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [page, animationsEnabled, transitionOpacity]);
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(
      () =>
        setTimerSeconds((s) => {
          if (s <= 1) {
            setTimerRunning(false);
            setTimerBreak((v) => !v);
            return (timerBreak ? focusMinutes : breakMinutes) * 60;
          }
          return s - 1;
        }),
      1000,
    );
    return () => clearInterval(id);
  }, [timerRunning, timerBreak, focusMinutes, breakMinutes]);
  useEffect(() => {
    const phrase = "Good to see you. What’s on your mind?";
    const typingDurationMs = 2000;
    const timeout = setTimeout(() => {
      setSubheaderText((current) => current.length >= phrase.length ? "" : phrase.slice(0, current.length + 1));
    }, subheaderText.length >= phrase.length ? 1400 : typingDurationMs / phrase.length);
    return () => clearTimeout(timeout);
  }, [subheaderText]);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    client.auth
      .getSession()
      .then(({ data }) => setAuthUser(data.session?.user ?? null))
      .catch(() => {});
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) =>
      setAuthUser(session?.user ?? null),
    );
    Linking.getInitialURL()
      .then(async (url) => {
        if (url) await completeAuthRedirect(client, url);
      })
      .catch(() => {});
    const linkSubscription = Linking.addEventListener("url", ({ url }) =>
      completeAuthRedirect(client, url).catch(() => {}),
    );
    return () => {
      subscription.unsubscribe();
      linkSubscription.remove();
    };
  }, []);

  const visibleNotes = useMemo(
    () =>
      notes
        .filter((n) =>
          `${n.title} ${n.blocks.map((b) => b.text ?? "").join(" ")}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .sort(
          (a, b) =>
            Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
            b.updatedAt - a.updatedAt,
        ),
    [notes, query],
  );
  const visibleTasks = useMemo(
    () =>
      tasks
        .filter((t) => (filter === "Tasks" || !t.done) && t.title.toLowerCase().includes(query.toLowerCase()))
        .sort(
          (a, b) =>
            Number(a.done) - Number(b.done) ||
            (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity),
        ),
    [tasks, query, filter],
  );
  const openNewNote = () => {
    const firstBlockId = uid();
    setActiveNoteBlockId(firstBlockId);
    setEditing({
      id: uid(),
      title: "",
      blocks: [{ id: firstBlockId, type: "paragraph", text: "" }],
      updatedAt: Date.now(),
    });
  };
  const saveNote = (note: Note) => {
    if (
      !note.title.trim() &&
      !note.blocks.some(
        (b) =>
          b.text?.trim() || b.uri || b.type === "table" || b.type === "graph" || b.type === "checkbox",
      )
    )
      return setEditing(null);
    const saved = {
      ...note,
      title: note.title.trim() || "Untitled",
      updatedAt: Date.now(),
    };
    setNotes((prev) =>
      prev.some((n) => n.id === saved.id)
        ? prev.map((n) => (n.id === saved.id ? saved : n))
        : [saved, ...prev],
    );
    setEditing(null);
  };
  const deleteNote = (note: Note) => {
    setNoteMenuOpen(false);
    Alert.alert("Delete note?", `“${note.title || "Untitled"}” will be deleted.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setNotes((prev) => prev.filter((item) => item.id !== note.id));
          setEditing(null);
        },
      },
    ]);
  };
  const openNoteActions = (note: Note) => {
    setNoteActionTarget(note);
    setConfirmingNoteDelete(false);
  };
  const addTask = async () => {
    const title = taskTitle.trim();
    if (!title) return;
    let dueAt: number | undefined = taskDeadline
      ? new Date(`${taskDeadline}T09:00:00`).getTime()
      : undefined;
    if (taskDue !== "None") {
      const due = new Date();
      due.setDate(due.getDate() + (taskDue === "Tomorrow" ? 1 : 0));
      due.setHours(9, 0, 0, 0);
      if (due.getTime() <= Date.now()) due.setTime(Date.now() + 60000);
      dueAt = due.getTime();
    }
    if (taskDue === "None" && taskDeadline)
      dueAt = new Date(`${taskDeadline}T09:00:00`).getTime();
    if (taskDeadline && (!dueAt || Number.isNaN(dueAt))) {
      Alert.alert("Check the deadline", "Enter a date as YYYY-MM-DD.");
      return;
    }
    if (editingTaskId) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === editingTaskId
            ? {
                ...t,
                title,
                description: taskDescription.trim(),
                subtasks: taskSubtasks
                  .split("\n")
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .map((x, i) => ({
                    id: `${editingTaskId}-${i}`,
                    title: x,
                    done:
                      t.subtasks?.find((st) => st.title === x)?.done ?? false,
                  })),
                dueAt,
              }
            : t,
        ),
      );
      setTaskModal(false);
      setEditingTaskId(null);
      setTaskTitle("");
      setTaskDescription("");
      setTaskSubtasks("");
      setTaskDeadline("");
      setTaskDue("Tomorrow");
      return;
    }
    let notificationId: string | undefined;
    if (dueAt && Platform.OS !== "web")
      try {
        const permission = await Notifications.requestPermissionsAsync();
        if (permission.granted)
          notificationId = await Notifications.scheduleNotificationAsync({
            content: { title: "A little reminder", body: title, sound: true },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: dueAt,
            },
          });
        else
          Alert.alert(
            "Notifications are off",
            "Your task is saved. Turn on notifications in Settings if you’d like a deadline reminder.",
          );
      } catch {
        Alert.alert(
          "Reminder unavailable",
          "Your task is saved, but a notification could not be scheduled. Check notification permissions in Settings.",
        );
      }
    const taskId = uid();
    setTasks((prev) => [
      {
        id: taskId,
        title,
        description: taskDescription.trim(),
        subtasks: taskSubtasks
          .split("\n")
          .map((x, i) => x.trim())
          .filter(Boolean)
          .map((title, i) => ({ id: `${taskId}-${i}`, title, done: false })),
        dueAt,
        done: false,
        notificationId,
      },
      ...prev,
    ]);
    setTaskTitle("");
    setTaskDescription("");
    setTaskSubtasks("");
    setTaskDeadline("");
    setTaskModal(false);
    setTaskDue("Tomorrow");
  };
  const openTaskEditor = (task?: Task) => {
    setEditingTaskId(task?.id ?? null);
    setTaskTitle(task?.title ?? "");
    setTaskDescription(task?.description ?? "");
    setTaskSubtasks(task?.subtasks?.map((st) => st.title).join("\n") ?? "");
    setTaskDeadline(
      task?.dueAt ? new Date(task.dueAt).toISOString().slice(0, 10) : "",
    );
    setTaskDue(task?.dueAt ? "None" : "Tomorrow");
    setTaskModal(true);
  };
  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "text/plain",
        "text/csv",
      ],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets[0]) {
      setDocumentName(result.assets[0].name);
      setDocumentText("");
      setAddMenuOpen(false);
      setDocumentActionsOpen(true);
    }
  };
  const createCardsFromText = () => {
    const lines = documentText
      .split(/[\n.!?]+/)
      .map((x) => x.trim())
      .filter((x) => x.length > 10);
    if (!lines.length) {
      Alert.alert(
        "Add source text",
        "Paste or type text from your document first.",
      );
      return;
    }
    const generated = lines
      .slice(0, 40)
      .map((line, i) => ({
        front: `What should you remember about point ${i + 1}?`,
        back: line,
      }));
    setFlashcards((prev) => [...prev, ...generated]);
    setPage("flashcards");
    Alert.alert(
      "Flashcards created",
      `Added ${generated.length} cards from the text you provided.`,
    );
  };
  const summarizeDocument = () => {
    const points = documentText
      .split(/[\n.!?]+/)
      .map((x) => x.trim())
      .filter((x) => x.length > 10)
      .slice(0, 8);
    if (!points.length) {
      Alert.alert(
        "Add source text",
        "Paste or type text from your document first.",
      );
      return;
    }
    setNotes((prev) => [
      {
        id: uid(),
        title: `Key points · ${documentName || "Document"}`,
        blocks: [
          {
            id: uid(),
            type: "paragraph",
            text: points.map((x) => `• ${x}`).join("\n"),
          },
        ],
        updatedAt: Date.now(),
      },
      ...prev,
    ]);
    setPage("home");
    setFilter("Notes");
  };
  const makeDocumentNote = () => {
    if (!documentText.trim()) {
      Alert.alert(
        "Add source text",
        "Paste or type text from your document first.",
      );
      return;
    }
    setNotes((prev) => [
      {
        id: uid(),
        title: documentName || "Document notes",
        blocks: [{ id: uid(), type: "paragraph", text: documentText.trim() }],
        updatedAt: Date.now(),
      },
      ...prev,
    ]);
    setPage("home");
    setFilter("Notes");
  };
  const saveFlashcard = () => {
    if (!flashcardFront.trim() || !flashcardBack.trim()) return;
    const card = { front: flashcardFront.trim(), back: flashcardBack.trim() };
    if (editingFlashcardIndex !== null) {
      setFlashcards((prev) => prev.map((item, index) => index === editingFlashcardIndex ? card : item));
      setEditingFlashcardIndex(null);
    } else setFlashcards((prev) => [...prev, card]);
    setFlashcardFront("");
    setFlashcardBack("");
  };
  const pickFont = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        "font/ttf",
        "font/otf",
        "application/x-font-ttf",
        "application/x-font-opentype",
      ],
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets[0]) {
      try {
        const family = "NoticaCustom";
        await loadAsync({ [family]: result.assets[0].uri });
        setCustomFont(family);
        Alert.alert(
          "Font loaded",
          `${result.assets[0].name} is available for this session.`,
        );
      } catch {
        Alert.alert(
          "Could not load font",
          "Choose a valid TTF or OTF font file.",
        );
      }
    }
  };
  const toggleTask = async (task: Task) => {
    if (!task.done && task.notificationId && Platform.OS !== "web")
      await Notifications.cancelScheduledNotificationAsync(
        task.notificationId,
      ).catch(() => {});
    if (
      task.done &&
      task.dueAt &&
      task.dueAt > Date.now() &&
      Platform.OS !== "web"
    )
      try {
        const notificationId = await Notifications.scheduleNotificationAsync({
          content: {
            title: "A little reminder",
            body: task.title,
            sound: true,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: task.dueAt,
          },
        });
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id ? { ...t, done: false, notificationId } : t,
          ),
        );
        return;
      } catch {
        /* Completion still updates. */
      }
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t)),
    );
  };
  const updateBlock = (id: string, text: string) =>
    setEditing(
      (n) =>
        n && {
          ...n,
          blocks: n.blocks.map((b) => (b.id === id ? { ...b, text } : b)),
        },
    );
  const updateRichBlock = (id: string, html: string) => setEditing((note) => note && ({
    ...note,
    blocks: note.blocks.map((block) => block.id === id ? { ...block, html, text: htmlToPlainText(html) } : block),
  }));
  const removeTableRow = (blockId: string, rowIndex: number) => setEditing((note) => {
    if (!note) return note;
    const block = note.blocks.find((item) => item.id === blockId);
    const rows = block?.rows?.filter((_, index) => index !== rowIndex) ?? [];
    return { ...note, blocks: rows.length ? note.blocks.map((item) => item.id === blockId ? { ...item, rows } : item) : note.blocks.filter((item) => item.id !== blockId) };
  });
  const removeGraphValue = (blockId: string, valueIndex: number) => setEditing((note) => {
    if (!note) return note;
    const block = note.blocks.find((item) => item.id === blockId);
    const values = block?.values?.filter((_, index) => index !== valueIndex) ?? [];
    return { ...note, blocks: values.length ? note.blocks.map((item) => item.id === blockId ? { ...item, values } : item) : note.blocks.filter((item) => item.id !== blockId) };
  });
  const addBlock = async (type: Block["type"]) => {
    setInsertModal(false);
    if (type === "image") {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      setEditing(
        (n) =>
          n && {
            ...n,
            blocks: [
              ...n.blocks,
              { id: uid(), type: "image", uri: result.assets[0].uri },
            ],
          },
      );
      return;
    }
    const block: Block =
      type === "table"
        ? {
            id: uid(),
            type,
            rows: [
              ["Topic", "Notes"],
              ["Idea", "Add a thought"],
              ["Next step", ""],
            ],
          }
        : type === "graph"
          ? { id: uid(), type, values: [24, 42, 33, 62, 48, 78] }
          : { id: uid(), type, text: "" };
    setEditing((n) => n && { ...n, blocks: [...n.blocks, block] });
  };
  const updateCell = (
    blockId: string,
    row: number,
    col: number,
    value: string,
  ) =>
    setEditing((note) => {
      if (!note) return note;
      const block = note.blocks.find((item) => item.id === blockId);
      const rows = block?.rows?.map((cells, rowIndex) => rowIndex === row ? cells.map((cell, colIndex) => colIndex === col ? value : cell) : cells) ?? [];
      if (!rows.some((cells) => cells.some((cell) => cell.trim()))) {
        return { ...note, blocks: note.blocks.filter((item) => item.id !== blockId) };
      }
      return { ...note, blocks: note.blocks.map((item) => item.id === blockId ? { ...item, rows } : item) };
    });
  const updateGraphValue = (blockId: string, index: number, value: string) =>
    setEditing(
      (n) =>
        n && {
          ...n,
          blocks: n.blocks.map((b) =>
            b.id === blockId
              ? {
                  ...b,
                  values: b.values?.map((v, i) =>
                    i === index
                      ? Math.max(0, Math.min(100, Number(value) || 0))
                      : v,
                  ),
                }
              : b,
          ),
        },
    );
  const submitAccount = async () => {
    if (!supabase) {
      setAuthMessage(
        "Connect a Supabase project first by adding its URL and publishable key to .env.",
      );
      return;
    }
    if (!accountEmail.trim() || !accountPassword) {
      setAuthMessage("Enter your email and password to continue.");
      return;
    }
    if (accountMode === "signup" && !accountName.trim()) {
      setAuthMessage("Add your name to create your account.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    try {
      if (accountMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: accountEmail.trim(),
          password: accountPassword,
          options: {
            data: { full_name: accountName.trim() },
            emailRedirectTo: Linking.createURL("auth/callback"),
          },
        });
        if (error) throw error;
        setAuthMessage(
          data.session
            ? "Your Notica account is ready."
            : "Check your email to confirm your new account.",
        );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: accountEmail.trim(),
          password: accountPassword,
        });
        if (error) throw error;
        setAuthMessage("You’re signed in. Welcome back.");
      }
    } catch (error) {
      setAuthMessage(
        error instanceof Error
          ? error.message
          : "Could not complete sign-in. Please try again.",
      );
    } finally {
      setAuthBusy(false);
    }
  };
  const completeAuthRedirect = async (
    client: NonNullable<typeof supabase>,
    url: string,
  ) => {
    const parsed = new URL(url);
    const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    const oauthError =
      parsed.searchParams.get("error_description") ??
      hash.get("error_description") ??
      parsed.searchParams.get("error") ??
      hash.get("error");
    if (oauthError) throw new Error(oauthError);
    const code = parsed.searchParams.get("code");
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      return;
    }
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    if (accessToken && refreshToken) {
      const { error } = await client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) throw error;
    }
  };
  const signInWithGoogle = async () => {
    if (!supabase) {
      setAuthMessage(
        "Connect a Supabase project first by adding its URL and publishable key to .env.",
      );
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    try {
      if (supabaseUrl && supabasePublishableKey) {
        const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
          headers: { apikey: supabasePublishableKey },
        }).catch(() => null);
        if (res?.ok) {
          const settings = (await res.json().catch(() => null)) as
            | { external?: { google?: boolean } }
            | null;
          if (settings?.external?.google === false) {
            throw new Error(
              "Google sign-in is not enabled in your Supabase project yet. Enable Google under Authentication → Sign In / Providers, or sign in with email.",
            );
          }
        }
      }
      const redirectTo = Linking.createURL("auth/callback");
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (!data.url) throw new Error("Google sign-in could not be opened.");
      const result = await WebBrowser.openAuthSessionAsync(
        data.url,
        redirectTo,
      );
      if (result.type === "success") {
        await completeAuthRedirect(supabase, result.url);
      }
    } catch (error) {
      setAuthMessage(
        error instanceof Error
          ? error.message
          : "Google sign-in could not be completed.",
      );
    } finally {
      setAuthBusy(false);
    }
  };
  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setAuthMessage(error?.message ?? "You’ve signed out.");
  };

  return (
    <SafeAreaProvider>
      <DarkThemeContext.Provider value={darkMode}>
      <SafeAreaView
        style={[s.safe, darkMode && { backgroundColor: "#20211F" }]}
        edges={["top"]}
      >
        <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} />
        {editing ? (
          <KeyboardAvoidingView
            style={[s.fill, darkMode && { backgroundColor: "#20211F" }]}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={[s.editorTop, { zIndex: 10 }]}>
              <Pressable style={s.iconButton} onPress={() => saveNote(editing)}>
                <Icon name="chevron-left" size={23} />
              </Pressable>
              <Text style={[s.savedText, { flex: 1, textAlign: "center" }]}>Saved to your space</Text>
              <View style={{ flexDirection: "row" }}>
                <Pressable
                  accessibilityLabel="Change note icon"
                  style={s.iconButton}
                  onPress={() =>
                    setEditing(
                      (n) =>
                        n && {
                          ...n,
                          icon:
                            n.icon === "bookmark"
                              ? "heart"
                              : n.icon === "heart"
                                ? "star"
                                : n.icon === "star"
                                  ? "calendar"
                                  : "bookmark",
                        },
                    )
                  }
                >
                  <Icon
                    name={editing.icon ?? "file-text"}
                    size={18}
                    color={COLORS.green}
                  />
                </Pressable>
                <Pressable
                  accessibilityLabel="Note options"
                  style={s.iconButton}
                  onPress={() => setNoteMenuOpen((open) => !open)}
                >
                  <Icon name="more-vertical" size={19} color={COLORS.secondary} />
                </Pressable>
              </View>
              {noteMenuOpen ? (
                <View style={s.noteDropdown}>
                  {([
                    ["image", "Image", "image"],
                    ["table", "Table", "grid"],
                    ["graph", "Graph", "bar-chart-2"],
                  ] as const).map(([type, label, icon]) => (
                    <Pressable
                      key={type}
                      accessibilityRole="button"
                      onPress={() => {
                        setNoteMenuOpen(false);
                        addBlock(type);
                      }}
                      style={s.noteDropdownItem}
                    >
                      <Icon name={icon} size={16} color={COLORS.green} />
                      <Text style={s.noteDropdownText}>Add {label.toLowerCase()}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => deleteNote(editing)}
                    style={s.noteDropdownItem}
                  >
                    <Icon name="trash-2" size={16} color="#B54747" />
                    <Text style={s.noteDropdownText}>Delete note</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
            <ScrollView
              contentContainerStyle={[
                s.editorContent,
                darkMode && { backgroundColor: "#20211F" },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                value={editing.title}
                onChangeText={(title) =>
                  setEditing((n) => n && { ...n, title })
                }
                placeholder="Give this note a title"
                placeholderTextColor={COLORS.muted}
                style={[
                  s.titleInput,
                  {
                    color: darkMode ? "#D4D2C9" : COLORS.ink,
                    fontSize: 29 * fontScale,
                    fontFamily: customFont ?? undefined,
                  },
                ]}
                multiline
              />
              {editing.blocks.map((block) => (
                <View key={block.id} style={s.block}>
                  {block.type === "paragraph" ? (
                    <RichEditor
  ref={(editor) => { if (editor) { richEditorRefs.current[block.id] = editor; if (block.id === activeNoteBlockId) activeRichEditor.current = editor; } else delete richEditorRefs.current[block.id]; }}
  initialContentHTML={block.html ?? `<div>${escapeHtml(block.text ?? "")}</div>`}
  onChange={(html) => updateRichBlock(block.id, html)}
  onFocus={() => { setActiveNoteBlockId(block.id); activeRichEditor.current = richEditorRefs.current[block.id] ?? null; }}
  placeholder="Start wherever you are"
  style={s.richTextEditor}
  editorStyle={{
    backgroundColor: darkMode ? "#20211F" : COLORS.bg,
    color: darkMode ? "#F0EEE6" : "#55544D",
    caretColor: darkMode ? "#F0EEE6" : COLORS.ink,
    placeholderColor: darkMode ? "#B0AEA4" : "#AEACA4",
    contentCSSText: `font-size:${15 * fontScale}px;font-family:${customFont ?? "-apple-system, sans-serif"};`,
    cssText: darkMode
      ? "body, .pell-content, .pell-content * { color: #F0EEE6 !important; } a { color: #A9D1AE !important; } pre, code { background: #2B2C28 !important; color: #F0EEE6 !important; } blockquote { border-left-color: #526756 !important; color: #C9C7BD !important; }"
      : "",
  }}
  useContainer={false}
  initialHeight={170}
  pasteAsPlainText={false}
/>
                  ) : null}
                  {block.type === "checkbox" ? (
                    <View style={s.checkboxBlock}>
                      <Pressable onPress={() => setEditing((note) => note && ({ ...note, blocks: note.blocks.map((item) => item.id === block.id ? { ...item, checked: !item.checked } : item) }))} style={s.noteCheckbox}>
                        <Icon name={block.checked ? "check-square" : "square"} size={19} color={COLORS.green} />
                      </Pressable>
                      <TextInput value={block.text} onFocus={() => { setActiveNoteBlockId(null); activeRichEditor.current = null; }} onChangeText={(text) => updateBlock(block.id, text)} placeholder="Checklist item" style={[s.bodyInput, { flex: 1, minHeight: 42, textDecorationLine: block.checked ? "line-through" : "none" }]} />
                    </View>
                  ) : null}
                  {block.type === "image" && block.uri ? (
                    <Image
                      source={{ uri: block.uri }}
                      style={s.noteImage}
                      resizeMode="cover"
                    />
                  ) : null}
                  {block.type === "table" ? (
                    <View>
                      <Text style={s.blockLabel}>
                        TABLE · TAP A CELL TO EDIT
                      </Text>
                      <View style={s.table}>
                        {block.rows?.map((row, ri) => (
                          <View key={ri} style={s.tableRow}>
                            {row.map((cell, ci) => (
                              <TextInput
                                key={ci}
                                value={cell}
                                onChangeText={(v) =>
                                  updateCell(block.id, ri, ci, v)
                                }
                                style={[
                                  s.tableCell,
                                  ri === 0 && s.tableHeaderCell,
                                ]}
                                placeholder="—"
                                placeholderTextColor={COLORS.muted}
                              />
                            ))}
                            <Pressable
                              accessibilityLabel={`Remove row ${ri + 1}`}
                              onPress={() => removeTableRow(block.id, ri)}
                              style={{
                                justifyContent: "center",
                                paddingHorizontal: 7,
                              }}
                            >
                              <Icon name="x" size={13} color={COLORS.muted} />
                            </Pressable>
                          </View>
                        ))}
                      </View>
                      <Pressable
                        onPress={() =>
                          setEditing(
                            (n) =>
                              n && {
                                ...n,
                                blocks: n.blocks.map((b) =>
                                  b.id === block.id && b.rows
                                    ? {
                                        ...b,
                                        rows: [
                                          ...b.rows,
                                          Array(b.rows[0]?.length ?? 2).fill(
                                            "",
                                          ),
                                        ],
                                      }
                                    : b,
                                ),
                              },
                          )
                        }
                        style={s.addRow}
                      >
                        <Icon name="plus" size={13} color={COLORS.green} />
                        <Text style={s.addRowText}>Add a row</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {block.type === "graph" ? (
                    <View>
                      <Text style={s.blockLabel}>
                        A LITTLE TREND · EDIT VALUES
                      </Text>
                      <View style={s.graphCard}>
                        <Svg width="100%" height="160" viewBox="0 0 320 160">
                          <Line
                            x1="22"
                            y1="130"
                            x2="306"
                            y2="130"
                            stroke={darkMode ? "#3E4039" : COLORS.line}
                            strokeWidth="1"
                          />
                          {[1, 2, 3].map((i) => (
                            <Line
                              key={i}
                              x1="22"
                              y1={30 + i * 25}
                              x2="306"
                              y2={30 + i * 25}
                              stroke={darkMode ? "#3E4039" : COLORS.line}
                              strokeWidth="1"
                              strokeDasharray="3 5"
                            />
                          ))}
                          <Polyline
                            points={(block.values ?? [])
                              .map(
                                (v, i, arr) =>
                                  `${30 + i * (270 / Math.max(arr.length - 1, 1))},${125 - v}`,
                              )
                              .join(" ")}
                            fill="none"
                            stroke={darkMode ? "#A9D1AE" : COLORS.green}
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {(block.values ?? []).map((v, i, arr) => (
                            <Circle
                              key={i}
                              cx={30 + i * (270 / Math.max(arr.length - 1, 1))}
                              cy={125 - v}
                              r="4"
                              fill={darkMode ? "#A9D1AE" : COLORS.green}
                            />
                          ))}
                          {["M", "T", "W", "T", "F", "S"].map((v, i) => (
                            <SvgText
                              key={i}
                              x={30 + i * 54}
                              y="151"
                              fill={darkMode ? "#D7D5CC" : COLORS.secondary}
                              fontSize="10"
                              textAnchor="middle"
                            >
                              {v}
                            </SvgText>
                          ))}
                        </Svg>
                        <View style={{ flexDirection: "row", gap: 5 }}>
                          {(block.values ?? []).map((v, i) => (
                            <View key={i} style={s.graphValueCell}>
                              <TextInput
                                value={String(v)}
                                onFocus={() => { setActiveNoteBlockId(null); activeRichEditor.current = null; }}
                                onChangeText={(value) => updateGraphValue(block.id, i, value)}
                                keyboardType="number-pad"
                                style={[s.tableCell, { textAlign: "center", paddingHorizontal: 2 }]}
                              />
                              <Pressable accessibilityLabel={`Remove graph value ${i + 1}`} onPress={() => removeGraphValue(block.id, i)} style={s.removeGraphValue}>
                                <Icon name="x" size={12} color={COLORS.muted} />
                              </Pressable>
                            </View>
                          ))}
                        </View>
                        <Text style={s.graphCaption}>
                          Your week, at a glance
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ))}
            </ScrollView>
            <View style={s.formatBar}>
              <RichToolbar
                key={activeNoteBlockId ?? "no-active-rich-block"}
                editor={activeRichEditor}
                actions={[richActions.heading1, richActions.heading2, richActions.heading3, richActions.heading4, richActions.heading5, richActions.setBold, richActions.setItalic]}
                renderAction={(action: string, selected: boolean) => {
                  const level = [richActions.heading1, richActions.heading2, richActions.heading3, richActions.heading4, richActions.heading5].indexOf(action as never) + 1;
                  const label = level > 0 ? `H${level}` : action === richActions.setBold ? "B" : "T";
                  return <Pressable key={action} accessibilityLabel={level ? `Heading ${level}` : action === richActions.setBold ? "Bold" : "Italic"} onPress={() => {
                    if (level) activeRichEditor.current?.commandDOM(`document.execCommand('formatBlock', false, '${selected ? "p" : `h${level}`}')`);
                    else activeRichEditor.current?.commandDOM(`document.execCommand('${action === richActions.setBold ? "bold" : "italic"}', false, null)`);
                  }} style={[s.formatButton, selected && s.formatButtonActive]}>
                    <Text style={[s.formatLabel, action === richActions.setBold && { fontWeight: "800" }, action === richActions.setItalic && { fontStyle: "italic" }, selected && s.formatLabelActive]}>{label}</Text>
                  </Pressable>;
                }}
                style={s.richToolbar}
                flatContainerStyle={s.richToolbarActions}
                selectedButtonStyle={darkMode ? { backgroundColor: "#35463A", borderColor: "#657C68" } : s.formatButtonActive}
              />
              <Pressable accessibilityLabel="Add checkbox" onPress={() => activeRichEditor.current?.insertHTML('<ul><li><input type="checkbox" />&nbsp;</li></ul><div><br></div>')} style={s.formatButton}>
                <Icon name="check-square" size={18} color={COLORS.secondary} />
              </Pressable>
            </View>
            <Modal
              transparent
              animationType="fade"
              visible={insertModal}
              onRequestClose={() => setInsertModal(false)}
            >
              <Pressable
                style={s.modalShade}
                onPress={() => setInsertModal(false)}
              >
                <PopupBlur />
                <Pressable
                  style={[s.sheet, { paddingBottom: 34 }]}
                  onPress={(e) => e.stopPropagation()}
                >
                  <View style={s.sheetHandle} />
                  <Text style={s.sheetTitle}>Add a little something</Text>
                  <Text style={s.sheetSub}>Make this note your own.</Text>
                  {(
                    [
                      ["image", "Image", "Add a photo from your library"],
                      ["table", "Table", "Organize details in rows"],
                      ["graph", "Graph", "A simple visual for your ideas"],
                    ] as const
                  ).map(([type, label, sub]) => (
                    <Pressable
                      key={type}
                      style={s.insertRow}
                      onPress={() => addBlock(type)}
                    >
                      <View style={s.insertIcon}>
                        <Icon
                          name={
                            type === "image"
                              ? "image"
                              : type === "table"
                                ? "grid"
                                : "bar-chart-2"
                          }
                          size={18}
                          color={COLORS.green}
                        />
                      </View>
                      <View>
                        <Text style={s.insertLabel}>{label}</Text>
                        <Text style={s.insertSub}>{sub}</Text>
                      </View>
                      <Icon
                        name="chevron-right"
                        size={17}
                        color={COLORS.muted}
                      />
                    </Pressable>
                  ))}
                </Pressable>
              </Pressable>
            </Modal>
          </KeyboardAvoidingView>
        ) : (
          <>
            <View
              style={[
                s.header,
                darkMode && {
                  backgroundColor: "#20211F",
                  borderColor: "#383934",
                },
              ]}
            >
              <View style={s.brand}>
                <View style={s.brandIcon}>
                  <Icon name="feather" size={17} color={COLORS.green} />
                </View>
                <Text
                  style={[
                    s.brandName,
                    darkMode && { color: "#D4D2C9" },
                    customFont ? { fontFamily: customFont } : null,
                  ]}
                >
                  Notica
                </Text>
              </View>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <Pressable
                  style={s.iconButton}
                  accessibilityLabel="Settings"
                  onPress={() => setPage("settings")}
                >
                  <Icon name="settings" size={18} color={COLORS.green} />
                </Pressable>
                <Pressable
                  style={s.profileButton}
                  accessibilityLabel="Open profile"
                  onPress={() => {
                    setProfileOpen(true);
                    setAuthMessage("");
                  }}
                >
                  <Text style={s.profileInitial}>
                    {authUser?.user_metadata?.full_name?.[0]?.toUpperCase() ??
                      "A"}
                  </Text>
                </Pressable>
              </View>
            </View>
            <Animated.View style={{ flex: 1, opacity: transitionOpacity }}>
              {page === "home" ? (
                <ScrollView
                  contentContainerStyle={[
                    s.homeContent,
                    darkMode && { backgroundColor: "#20211F" },
                  ]}
                  keyboardShouldPersistTaps="handled"
                >
                  <Text style={s.eyebrow}>YOUR QUIET CORNER</Text>
                  <Text
                    style={[
                      s.greeting,
                      {
                        fontSize: 39 * fontScale,
                        color: darkMode ? "#D4D2C9" : COLORS.ink,
                      },
                    ]}
                  >
                    A little room{"\n"}to think.
                  </Text>
                  <Text
                    style={[s.greetingSub, darkMode && { color: "#C3C0B5" }]}
                  >
                    {subheaderText}
                  </Text>
                  <View
                    style={[
                      s.searchBox,
                      darkMode && {
                        backgroundColor: "#252623",
                        borderColor: "#484943",
                      },
                    ]}
                  >
                    <Icon name="search" size={17} color={COLORS.secondary} />
                    <TextInput
                      value={query}
                      onChangeText={setQuery}
                      placeholder="Find a thought or a task..."
                      placeholderTextColor={COLORS.muted}
                      style={[
                        s.searchInput,
                        {
                          fontSize: 12 * fontScale,
                          color: darkMode ? "#D4D2C9" : COLORS.ink,
                          fontFamily: customFont ?? undefined,
                        },
                      ]}
                      returnKeyType="search"
                    />
                    {query ? (
                      <Pressable onPress={() => setQuery("")}>
                        <Icon
                          name="x-circle"
                          size={16}
                          color={COLORS.secondary}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={s.filterRow}>
                    {(["All", "Notes", "Tasks"] as Filter[]).map((f) => (
                      <Pressable
                        key={f}
                        onPress={() => setFilter(f)}
                        style={[s.filterChip, filter === f && s.filterActive]}
                      >
                        <Text
                          style={[
                            s.filterText,
                            filter === f && s.filterTextActive,
                          ]}
                        >
                          {f}
                          {f === "Tasks"
                            ? ` · ${tasks.filter((t) => !t.done).length}`
                            : ""}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {filter !== "Notes" ? (
                    <View style={s.section}>
                      <View style={s.sectionHead}>
                        <View>
                          <Text style={s.sectionTitle}>On your list</Text>
                          <Text style={s.sectionHint}>
                            One thing at a time.
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => openTaskEditor()}
                          style={s.addSmall}
                        >
                          <Icon name="plus" size={15} color={COLORS.green} />
                          <Text style={s.addSmallText}>New task</Text>
                        </Pressable>
                      </View>
                      <View
                        style={[
                          s.taskCard,
                          darkMode && {
                            backgroundColor: "#252623",
                            borderColor: "#484943",
                          },
                        ]}
                      >
                        {visibleTasks.length ? (
                          visibleTasks.map((task, i) => (
                            <React.Fragment key={task.id}>
                            {task.done && (i === 0 || !visibleTasks[i - 1].done) ? (
                              <View style={s.finishedFolderHead}>
                                <Icon name="folder" size={15} color={COLORS.green} />
                                <Text style={s.finishedFolderTitle}>Finished tasks</Text>
                                <Text style={s.finishedFolderCount}>{visibleTasks.filter((item) => item.done).length}</Text>
                              </View>
                            ) : null}
                            <View
                              style={[s.taskRow, { position: "relative" }, i > 0 && s.rowDivider]}
                            >
                              <Pressable
                                onPress={() => toggleTask(task)}
                                hitSlop={8}
                                style={[
                                  s.checkbox,
                                  task.done && s.checkboxDone,
                                ]}
                              >
                                {task.done ? (
                                  <Icon name="check" size={12} color="#fff" />
                                ) : null}
                              </Pressable>
                              <View style={s.taskInfo}>
                                <Text
                                  style={[
                                    s.taskName,
                                    {
                                      fontSize: 11 * fontScale,
                                      color: darkMode ? "#D4D2C9" : COLORS.ink,
                                      fontFamily: customFont ?? undefined,
                                    },
                                    task.done && s.taskDone,
                                  ]}
                                >
                                  {task.title}
                                </Text>
                                {task.description ? (
                                  <Text style={s.dueText}>
                                    {task.description}
                                  </Text>
                                ) : null}
                                {task.subtasks?.map((st) => (
                                  <Pressable
                                    key={st.id}
                                    onPress={() =>
                                      setTasks((prev) =>
                                        prev.map((t) =>
                                          t.id === task.id
                                            ? {
                                                ...t,
                                                subtasks: t.subtasks?.map(
                                                  (x) =>
                                                    x.id === st.id
                                                      ? { ...x, done: !x.done }
                                                      : x,
                                                ),
                                              }
                                            : t,
                                        ),
                                      )
                                    }
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 5,
                                      marginTop: 4,
                                    }}
                                  >
                                    <Icon
                                      name={st.done ? "check-square" : "square"}
                                      size={12}
                                      color={COLORS.green}
                                    />
                                    <Text
                                      style={[
                                        s.dueText,
                                        st.done && {
                                          textDecorationLine: "line-through",
                                        },
                                      ]}
                                    >
                                      {st.title}
                                    </Text>
                                  </Pressable>
                                ))}
                                {task.dueAt && !task.done ? (
                                  <View style={s.dueRow}>
                                    <Icon
                                      name="bell"
                                      size={11}
                                      color={COLORS.green}
                                    />
                                    <Text style={s.dueText}>
                                      {relativeDate(task.dueAt)}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                              <Pressable
                                onPress={() => setOpenTaskMenuId((id) => id === task.id ? null : task.id)}
                                hitSlop={8}
                                style={s.taskMore}
                              >
                                <Icon
                                  name="more-horizontal"
                                  size={18}
                                  color={COLORS.muted}
                                />
                              </Pressable>
                              {openTaskMenuId === task.id ? (
                                <View style={s.taskDropdown}>
                                  <Pressable style={s.taskDropdownItem} onPress={() => { setOpenTaskMenuId(null); openTaskEditor(task); }}>
                                    <Icon name="edit-2" size={15} color={COLORS.secondary} />
                                    <Text style={s.taskDropdownText}>Edit task</Text>
                                  </Pressable>
                                  <Pressable style={s.taskDropdownItem} onPress={() => {
                                    setOpenTaskMenuId(null);
                                    if (task.notificationId && Platform.OS !== "web") Notifications.cancelScheduledNotificationAsync(task.notificationId).catch(() => {});
                                    setTasks((prev) => prev.filter((t) => t.id !== task.id));
                                  }}>
                                    <Icon name="trash-2" size={15} color="#B54747" />
                                    <Text style={s.taskDropdownText}>Delete task</Text>
                                  </Pressable>
                                </View>
                              ) : null}
                            </View>
                            </React.Fragment>
                          ))
                        ) : (
                          <Text style={s.emptyText}>
                            A clear list is a lovely thing.
                          </Text>
                        )}
                      </View>
                    </View>
                  ) : null}
                  {filter !== "Tasks" ? (
                    <View style={s.section}>
                      <View style={s.sectionHead}>
                        <View>
                          <Text style={s.sectionTitle}>Your notes</Text>
                          <Text style={s.sectionHint}>
                            Little thoughts, kept safe.
                          </Text>
                        </View>
                        <Pressable onPress={openNewNote} style={s.addSmall}>
                          <Icon name="plus" size={15} color={COLORS.green} />
                          <Text style={s.addSmallText}>New note</Text>
                        </Pressable>
                      </View>
                      {visibleNotes.length ? (
                        <View style={s.noteGrid}>
                          {visibleNotes.map((note, i) => (
                            <Pressable
                              key={note.id}
                              delayLongPress={pressDuration}
                              onLongPress={() => openNoteActions(note)}
                              onPress={() => {
                                setNoteActionTarget(null);
                                setConfirmingNoteDelete(false);
                                setActiveNoteBlockId(note.blocks.find((block) => block.type === "paragraph")?.id ?? null);
                                activeRichEditor.current = null;
                                setEditing(note);
                              }}
                              style={[
                                s.noteCard,
                                {
                                  backgroundColor:
                                    i % 3 === 0
                                      ? COLORS.pale
                                      : i % 3 === 1
                                        ? COLORS.peach
                                        : COLORS.yellow,
                                },
                              ]}
                            >
                              <View style={s.noteCardTop}>
                                <Icon
                                  name={
                                    note.icon ??
                                    (note.pinned ? "bookmark" : "file-text")
                                  }
                                  size={15}
                                  color={COLORS.green}
                                />
                                {note.pinned ? (
                                  <Text style={s.pinnedLabel}>KEPT CLOSE</Text>
                                ) : null}
                              </View>
                              <Text
                                style={[
                                  s.noteTitle,
                                  {
                                    fontSize: 14 * fontScale,
                                    fontFamily: customFont ?? undefined,
                                  },
                                ]}
                                numberOfLines={2}
                              >
                                {note.title || "Untitled"}
                              </Text>
                              <Text
                                style={[
                                  s.noteExcerpt,
                                  {
                                    fontSize: 10 * fontScale,
                                    fontFamily: customFont ?? undefined,
                                  },
                                ]}
                                numberOfLines={2}
                              >
                                {note.blocks.find((b) => b.text)?.text ||
                                  "A space for something new."}
                              </Text>
                              <View style={s.noteFoot}>
                                <Text style={s.noteDate}>
                                  {new Date(note.updatedAt).toLocaleDateString(
                                    [],
                                    { month: "short", day: "numeric" },
                                  )}
                                </Text>
                                <Icon
                                  name="arrow-up-right"
                                  size={14}
                                  color={COLORS.green}
                                />
                              </View>
                            </Pressable>
                          ))}
                        </View>
                      ) : (
                        <View style={s.emptyNotes}>
                          <Icon name="feather" size={20} color={COLORS.muted} />
                          <Text style={s.emptyText}>
                            No notes here just yet.
                          </Text>
                        </View>
                      )}
                    </View>
                  ) : null}
                  <View style={{ height: 100 }} />
                </ScrollView>
              ) : page === "pomodoro" ? (
              <ScrollView contentContainerStyle={{ alignItems: "center", padding: 24, paddingBottom: 48 }}>
                  <Pressable
                    onPress={() => {
                      setTimerRunning(false);
                      setPage("home");
                    }}
                    style={[s.iconButton, { alignSelf: "flex-start" }]}
                  >
                    <Icon name="chevron-left" size={23} />
                  </Pressable>
                  <Text style={[s.sectionTitle, { marginTop: 46 }]}>
                    {timerBreak ? "Take a little break" : "Focus time"}
                  </Text>
                  <Text
                    style={{
                      fontSize: 72,
                      color: COLORS.ink,
                      fontWeight: "300",
                      marginVertical: 28,
                    }}
                  >{`${String(Math.floor(timerSeconds / 60)).padStart(2, "0")}:${String(timerSeconds % 60).padStart(2, "0")}`}</Text>
                  <Pressable
                    onPress={() => setTimerRunning((v) => !v)}
                    style={[s.saveTaskButton, { width: 180 }]}
                  >
                    <Text style={s.saveTaskText}>
                      {timerRunning ? "Pause" : "Start focus"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setTimerRunning(false);
                      setTimerBreak(false);
                      setTimerSeconds(focusMinutes * 60);
                    }}
                    style={{ marginTop: 20 }}
                  >
                    <Text style={s.addRowText}>Reset timer</Text>
                  </Pressable>
                  <View style={{ width: "100%", maxWidth: 360, marginTop: 28 }}>
                    <Text style={s.inputLabel}>FOCUS · MINUTES</Text>
                    <View style={s.dueOptions}>
                      {[15, 30, 45].map((minutes) => (
                        <Pressable key={minutes} onPress={() => { setFocusMinutes(minutes); if (!timerRunning && !timerBreak) setTimerSeconds(minutes * 60); }} style={[s.dueOption, focusMinutes === minutes && s.dueOptionActive]}>
                          <Text style={s.dueOptionText}>{minutes}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput keyboardType="number-pad" placeholder="Custom focus minutes" onEndEditing={(e) => { const minutes = Number(e.nativeEvent.text); if (minutes > 0 && minutes <= 180) { setFocusMinutes(minutes); if (!timerRunning && !timerBreak) setTimerSeconds(minutes * 60); } }} style={[s.accountInput, { marginTop: 8 }]} />
                    <Text style={s.inputLabel}>BREAK · MINUTES</Text>
                    <View style={s.dueOptions}>
                      {[5, 10].map((minutes) => (
                        <Pressable key={minutes} onPress={() => { setBreakMinutes(minutes); if (!timerRunning && timerBreak) setTimerSeconds(minutes * 60); }} style={[s.dueOption, breakMinutes === minutes && s.dueOptionActive]}>
                          <Text style={s.dueOptionText}>{minutes}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput keyboardType="number-pad" placeholder="Custom break minutes" onEndEditing={(e) => { const minutes = Number(e.nativeEvent.text); if (minutes > 0 && minutes <= 60) { setBreakMinutes(minutes); if (!timerRunning && timerBreak) setTimerSeconds(minutes * 60); } }} style={[s.accountInput, { marginTop: 8 }]} />
                  </View>
                </ScrollView>
              ) : page === "settings" ? (
                <ScrollView
                  contentContainerStyle={[
                    s.profileContent,
                    darkMode && { backgroundColor: "#20211F" },
                  ]}
                >
                  <Pressable
                    onPress={() => setPage("home")}
                    style={s.iconButton}
                  >
                    <Icon name="chevron-left" size={23} />
                  </Pressable>
                  <Text
                    style={[
                      s.profileTitle,
                      {
                        marginTop: 16,
                        color: darkMode ? "#D4D2C9" : COLORS.ink,
                      },
                    ]}
                  >
                    Settings
                  </Text>
                  <Text style={s.sectionHint}>
                    Make Notica feel like yours.
                  </Text>
                  <Text style={s.inputLabel}>APPEARANCE</Text>
                  <View style={s.dueOptions}>
                    {(["Light", "Dark"] as const).map((t) => (
                      <Pressable
                        key={t}
                        onPress={() => setDarkMode(t === "Dark")}
                        style={[
                          s.dueOption,
                          darkMode === (t === "Dark") && s.dueOptionActive,
                        ]}
                      >
                        <Text style={s.dueOptionText}>{t}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={s.inputLabel}>TEXT SIZE</Text>
                  <View style={s.dueOptions}>
                    {[0.9, 1, 1.15, 1.3].map((v) => (
                      <Pressable
                        key={v}
                        onPress={() => setFontScale(v)}
                        style={[
                          s.dueOption,
                          fontScale === v && s.dueOptionActive,
                        ]}
                      >
                        <Text style={s.dueOptionText}>
                          {v === 1 ? "Default" : `${Math.round(v * 100)}%`}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={s.inputLabel}>FONT</Text>
                  <Pressable onPress={pickFont} style={s.googleButton}>
                    <Icon name="type" size={16} color={COLORS.green} />
                    <Text style={s.googleButtonText}>
                      {customFont
                        ? "Custom font loaded"
                        : "Upload TTF or OTF font"}
                    </Text>
                  </Pressable>
                  <Text style={s.inputLabel}>TRANSITIONS</Text>
                  <View style={s.dueOptions}>
                    {(["On", "Off"] as const).map((t) => (
                      <Pressable
                        key={t}
                        onPress={() => setAnimationsEnabled(t === "On")}
                        style={[
                          s.dueOption,
                          animationsEnabled === (t === "On") &&
                            s.dueOptionActive,
                        ]}
                      >
                        <Text style={s.dueOptionText}>{t}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={s.inputLabel}>PRESS AND HOLD DURATION · MS</Text>
                  <View style={s.dueOptions}>
                    {[200, 300, 500, 800].map((duration) => (
                      <Pressable key={duration} onPress={() => setPressDuration(duration)} style={[s.dueOption, pressDuration === duration && s.dueOptionActive]}>
                        <Text style={s.dueOptionText}>{duration}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput keyboardType="number-pad" placeholder="Custom duration in ms" onEndEditing={(event) => { const duration = Number(event.nativeEvent.text); if (duration >= 150 && duration <= 1500) setPressDuration(duration); }} style={[s.accountInput, { marginTop: 8 }]} />
                </ScrollView>
              ) : (
                <ScrollView contentContainerStyle={s.profileContent}>
                  <Pressable
                    onPress={() => setPage("home")}
                    style={s.iconButton}
                  >
                    <Icon name="chevron-left" size={23} />
                  </Pressable>
                  <Text style={s.profileTitle}>Flashcards</Text>
                  <Text style={s.sectionHint}>
                    Review saved cards or add one of your own.
                  </Text>
                  <View style={s.taskCard}>
                    <View style={s.flashcardHeader}>
                      <Text style={s.sectionTitle}>
                        {flashcards.length ? `${flashcardIndex + 1} / ${flashcards.length}` : "No cards yet"}
                      </Text>
                      {flashcards.length ? <Pressable accessibilityLabel="Flashcard options" onPress={() => setFlashcardMenuOpen((open) => !open)} style={s.taskMore}>
                        <Icon name="more-horizontal" size={19} color={COLORS.muted} />
                      </Pressable> : null}
                    </View>
                    {flashcardMenuOpen && flashcards[flashcardIndex] ? (
                      <View style={s.flashcardDropdown}>
                        <Pressable style={s.taskDropdownItem} onPress={() => {
                          const card = flashcards[flashcardIndex];
                          setFlashcardFront(card.front); setFlashcardBack(card.back); setEditingFlashcardIndex(flashcardIndex); setFlashcardMenuOpen(false);
                        }}><Icon name="edit-2" size={15} color={COLORS.secondary} /><Text style={s.taskDropdownText}>Edit card</Text></Pressable>
                        <Pressable style={s.taskDropdownItem} onPress={() => {
                          const card = flashcards[flashcardIndex]; setFlashcardMenuOpen(false);
                          Share.share({ title: "Flashcard", message: `${card.front}\n\n${card.back}` }).catch(() => {});
                        }}><Icon name="share-2" size={15} color={COLORS.green} /><Text style={s.taskDropdownText}>Share card</Text></Pressable>
                        <Pressable style={s.taskDropdownItem} onPress={() => {
                          setFlashcards((prev) => prev.filter((_, index) => index !== flashcardIndex));
                          setFlashcardIndex((index) => Math.max(0, Math.min(index, flashcards.length - 2)));
                          setFlashcardFlipped(false); setFlashcardMenuOpen(false);
                        }}><Icon name="trash-2" size={15} color="#B54747" /><Text style={s.taskDropdownText}>Delete card</Text></Pressable>
                      </View>
                    ) : null}
                    {flashcards.length ? (
                      <Pressable
                        onPress={() => setFlashcardFlipped((v) => !v)}
                        style={{ minHeight: 140, justifyContent: "center" }}
                      >
                        <Text style={s.greeting}>
                          {flashcardFlipped
                            ? flashcards[flashcardIndex]?.back
                            : flashcards[flashcardIndex]?.front}
                        </Text>
                        <Text style={s.sectionHint}>Tap to flip</Text>
                      </Pressable>
                    ) : null}
                    {flashcards.length ? <View style={s.dueOptions}>
                      <Pressable
                        onPress={() => {
                          setFlashcardIndex((i) => Math.max(0, i - 1));
                          setFlashcardFlipped(false);
                        }}
                        style={s.dueOption}
                      >
                        <Text style={s.dueOptionText}>Previous</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setFlashcardIndex((i) =>
                            Math.min(Math.max(0, flashcards.length - 1), i + 1),
                          );
                          setFlashcardFlipped(false);
                        }}
                        style={s.dueOption}
                      >
                        <Text style={s.dueOptionText}>Next</Text>
                      </Pressable>
                    </View> : null}
                  </View>
                  <Text style={s.inputLabel}>ADD A CARD</Text>
                  <TextInput
                    value={flashcardFront}
                    onChangeText={setFlashcardFront}
                    placeholder="Front / question"
                    style={s.accountInput}
                  />
                  <TextInput
                    value={flashcardBack}
                    onChangeText={setFlashcardBack}
                    placeholder="Back / answer"
                    style={[s.accountInput, { marginTop: 8 }]}
                  />
                  <Pressable onPress={saveFlashcard} style={s.saveTaskButton}>
                    <Text style={s.saveTaskText}>Save flashcard</Text>
                  </Pressable>
                  <Modal
                    transparent
                    animationType="fade"
                    visible={editingFlashcardIndex !== null}
                    onRequestClose={() => { setEditingFlashcardIndex(null); setFlashcardFront(""); setFlashcardBack(""); }}
                  >
                    <Pressable style={[s.modalShade, { justifyContent: "center", padding: 24 }]} onPress={() => { setEditingFlashcardIndex(null); setFlashcardFront(""); setFlashcardBack(""); }}>
                      <PopupBlur />
                      <Pressable style={s.noteActionPopup} onPress={(event) => event.stopPropagation()}>
                        <Text style={s.sheetTitle}>Edit flashcard</Text>
                        <Text style={s.sheetSub}>Update this card’s question and answer.</Text>
                        <TextInput value={flashcardFront} onChangeText={setFlashcardFront} placeholder="Front / question" style={s.accountInput} />
                        <TextInput value={flashcardBack} onChangeText={setFlashcardBack} placeholder="Back / answer" multiline style={[s.accountInput, { marginTop: 8, minHeight: 80, textAlignVertical: "top" }]} />
                        <View style={s.dueOptions}>
                          <Pressable style={[s.dueOption, { marginTop: 16 }]} onPress={() => { setEditingFlashcardIndex(null); setFlashcardFront(""); setFlashcardBack(""); }}><Text style={s.dueOptionText}>Cancel</Text></Pressable>
                          <Pressable style={[s.dueOption, { marginTop: 16, backgroundColor: COLORS.green }]} onPress={saveFlashcard}><Text style={{ color: "#fff", fontSize: 11, fontWeight: "600" }}>Save changes</Text></Pressable>
                        </View>
                      </Pressable>
                    </Pressable>
                  </Modal>
                </ScrollView>
              )}
              {page === "home" ? (
                <View
                  style={[
                    s.bottomBar,
                    darkMode && {
                      backgroundColor: "#20211F",
                      borderColor: "#383934",
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      setPage("home");
                      setFilter("All");
                    }}
                    style={s.navItem}
                  >
                    <Icon name="home" size={19} color={COLORS.green} />
                    <Text style={s.navActive}>Home</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setPage("pomodoro")}
                    style={s.navItem}
                  >
                    <Icon name="clock" size={18} color={COLORS.green} />
                    <Text style={s.navLabel}>Focus</Text>
                  </Pressable>
                  <View style={s.navCenterSlot} />
                  <Pressable
                    onPress={() => {
                      setPage("flashcards");
                      setFlashcardIndex(0);
                    }}
                    style={s.navItem}
                  >
                    <Icon name="layers" size={18} color={COLORS.green} />
                    <Text style={s.navLabel}>Cards</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setFilter("Tasks");
                      openTaskEditor();
                    }}
                    style={s.navItem}
                  >
                    <Icon
                      name="check-square"
                      size={19}
                      color={COLORS.secondary}
                    />
                    <Text style={s.navLabel}>Tasks</Text>
                  </Pressable>
                  <View pointerEvents="box-none" style={s.centerFabWrap}>
                    <Pressable onPress={() => setAddMenuOpen(true)} style={s.centerFab}>
                      <Icon name="plus" size={22} color="#fff" />
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </Animated.View>
            <Modal
              transparent
              animationType="fade"
              visible={taskModal}
              onRequestClose={() => {
                setTaskModal(false);
                setEditingTaskId(null);
              }}
            >
              <Pressable
                style={s.modalShade}
                onPress={() => setTaskModal(false)}
              >
                <PopupBlur />
                <Pressable
                  style={[s.sheet, { paddingBottom: 34 }]}
                  onPress={(e) => e.stopPropagation()}
                >
                  <View style={s.sheetHandle} />
                  <Text style={s.sheetTitle}>
                    {editingTaskId ? "Edit task" : "Make a little plan"}
                  </Text>
                  <Text style={s.sheetSub}>
                    Add a description, subtasks, and a deadline.
                  </Text>
                  <TextInput
                    value={taskTitle}
                    onChangeText={setTaskTitle}
                    placeholder="Task name"
                    placeholderTextColor={COLORS.muted}
                    style={s.taskInput}
                  />
                  <TextInput
                    value={taskDescription}
                    onChangeText={setTaskDescription}
                    placeholder="Description"
                    placeholderTextColor={COLORS.muted}
                    style={[s.taskInput, { marginTop: 8 }]}
                  />
                  <TextInput
                    value={taskSubtasks}
                    onChangeText={setTaskSubtasks}
                    placeholder="Subtasks (one per line)"
                    placeholderTextColor={COLORS.muted}
                    style={[s.taskInput, { marginTop: 8 }]}
                    multiline
                  />
                  <TextInput
                    value={taskDeadline}
                    onChangeText={(v) => {
                      setTaskDeadline(v);
                      if (v) setTaskDue("None");
                    }}
                    placeholder="Deadline YYYY-MM-DD (optional)"
                    placeholderTextColor={COLORS.muted}
                    style={[s.taskInput, { marginTop: 8 }]}
                  />
                  <Text style={s.dueLabel}>REMIND ME</Text>
                  <View style={s.dueOptions}>
                    {(["Today", "Tomorrow", "None"] as const).map((d) => (
                      <Pressable
                        key={d}
                        onPress={() => {
                          setTaskDue(d);
                          if (d !== "None") setTaskDeadline("");
                        }}
                        style={[
                          s.dueOption,
                          taskDue === d && s.dueOptionActive,
                        ]}
                      >
                        <Icon
                          name={d === "None" ? "bell-off" : "bell"}
                          size={14}
                          color={
                            taskDue === d ? COLORS.green : COLORS.secondary
                          }
                        />
                        <Text
                          style={[
                            s.dueOptionText,
                            taskDue === d && s.dueOptionTextActive,
                          ]}
                        >
                          {d}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Pressable onPress={addTask} style={s.saveTaskButton}>
                    <Text style={s.saveTaskText}>
                      {editingTaskId ? "Save task" : "Add to my list"}
                    </Text>
                    <Icon name="arrow-right" size={16} color="#fff" />
                  </Pressable>
                </Pressable>
              </Pressable>
            </Modal>
            <Modal
              transparent
              animationType="fade"
              visible={Boolean(noteActionTarget)}
              onRequestClose={() => setNoteActionTarget(null)}
            >
              <Pressable
                style={[s.modalShade, { justifyContent: "center", padding: 24 }]}
                onPress={() => setNoteActionTarget(null)}
              >
                <PopupBlur />
                <Pressable style={s.noteActionPopup} onPress={(event) => event.stopPropagation()}>
                  <Text style={s.sheetTitle}>
                    {confirmingNoteDelete ? "Delete this note?" : noteActionTarget?.title || "Note options"}
                  </Text>
                  <Text style={s.sheetSub}>
                    {confirmingNoteDelete ? "This note will be removed from your list." : "Would you like to delete or share it?"}
                  </Text>
                  {confirmingNoteDelete ? (
                    <View style={s.dueOptions}>
                      <Pressable style={s.dueOption} onPress={() => { setConfirmingNoteDelete(false); setNoteActionTarget(null); }}><Text style={s.dueOptionText}>Cancel</Text></Pressable>
                      <Pressable style={[s.dueOption, { backgroundColor: "#B54747" }]} onPress={() => { if (noteActionTarget) setNotes((prev) => prev.filter((note) => note.id !== noteActionTarget.id)); setConfirmingNoteDelete(false); setNoteActionTarget(null); }}><Text style={{ color: "#fff", fontSize: 11 }}>Delete</Text></Pressable>
                    </View>
                  ) : (
                    <View>
                      <Pressable style={s.noteDropdownItem} onPress={() => setConfirmingNoteDelete(true)}>
                        <Icon name="trash-2" size={16} color="#B54747" /><Text style={s.noteDropdownText}>Delete</Text>
                      </Pressable>
                      <Pressable style={s.noteDropdownItem} onPress={() => {
                        const note = noteActionTarget;
                        setNoteActionTarget(null);
                        if (note) {
                          const body = note.blocks.filter((block) => block.type === "paragraph" && block.text).map((block) => block.text).join("\n\n");
                          Share.share({ title: note.title || "Notica note", message: [note.title, body].filter(Boolean).join("\n\n") }).catch(() => {});
                        }
                      }}>
                        <Icon name="share-2" size={16} color={COLORS.green} /><Text style={s.noteDropdownText}>Share</Text>
                      </Pressable>
                    </View>
                  )}
                </Pressable>
              </Pressable>
            </Modal>
            <Modal transparent animationType="fade" visible={addMenuOpen} onRequestClose={() => setAddMenuOpen(false)}>
              <Pressable style={[s.modalShade, { justifyContent: "center", padding: 24 }]} onPress={() => setAddMenuOpen(false)}>
                <PopupBlur />
                <Pressable style={s.noteActionPopup} onPress={(event) => event.stopPropagation()}>
                  <Text style={s.sheetTitle}>Create something</Text>
                  <Text style={s.sheetSub}>Start a note or work from a document.</Text>
                  <Pressable style={s.noteDropdownItem} onPress={() => { setAddMenuOpen(false); openNewNote(); }}><Icon name="edit-3" size={17} color={COLORS.green} /><Text style={s.noteDropdownText}>New note</Text></Pressable>
                  <Pressable style={s.noteDropdownItem} onPress={pickDocument}><Icon name="upload" size={17} color={COLORS.green} /><Text style={s.noteDropdownText}>Upload PDF or document</Text></Pressable>
                </Pressable>
              </Pressable>
            </Modal>
            <Modal transparent animationType="fade" visible={documentActionsOpen} onRequestClose={() => setDocumentActionsOpen(false)}>
              <Pressable style={[s.modalShade, { justifyContent: "center", padding: 24 }]} onPress={() => setDocumentActionsOpen(false)}>
                <PopupBlur />
                <Pressable style={s.noteActionPopup} onPress={(event) => event.stopPropagation()}>
                  <Text style={s.sheetTitle}>Use this document</Text>
                  <Text style={s.sheetSub} numberOfLines={1}>{documentName}</Text>
                  <TextInput value={documentText} onChangeText={setDocumentText} placeholder="Paste or type the document text" multiline style={[s.accountInput, { minHeight: 100, textAlignVertical: "top" }]} />
                  <Pressable style={s.noteDropdownItem} onPress={() => { setDocumentActionsOpen(false); createCardsFromText(); }}><Icon name="layers" size={17} color={COLORS.green} /><Text style={s.noteDropdownText}>Create flashcards</Text></Pressable>
                  <Pressable style={s.noteDropdownItem} onPress={() => { setDocumentActionsOpen(false); makeDocumentNote(); }}><Icon name="file-text" size={17} color={COLORS.green} /><Text style={s.noteDropdownText}>Create a note</Text></Pressable>
                  <Pressable style={s.noteDropdownItem} onPress={() => { setDocumentActionsOpen(false); summarizeDocument(); }}><Icon name="list" size={17} color={COLORS.green} /><Text style={s.noteDropdownText}>Summarize contents</Text></Pressable>
                </Pressable>
              </Pressable>
            </Modal>
            <Modal
              visible={profileOpen}
              animationType="slide"
              onRequestClose={() => setProfileOpen(false)}
            >
              <SafeAreaView style={[s.profileSafe, darkMode && { backgroundColor: "#20211F" }]} edges={["top", "bottom"]}>
                <View style={s.profileHeader}>
                  <Pressable
                    onPress={() => setProfileOpen(false)}
                    style={s.iconButton}
                  >
                    <Icon name="chevron-left" size={23} />
                  </Pressable>
                  <Text style={s.profileHeaderTitle}>Your profile</Text>
                  <View style={{ width: 37 }} />
                </View>
                <ScrollView
                  contentContainerStyle={s.profileContent}
                  keyboardShouldPersistTaps="handled"
                >
                  <View style={s.profileHero}>
                    <View style={s.profileAvatar}>
                      <Text style={s.profileAvatarText}>
                        {authUser?.user_metadata?.full_name?.[0]?.toUpperCase() ??
                          "N"}
                      </Text>
                    </View>
                    <Text style={s.profileTitle}>
                      {authUser
                        ? authUser.user_metadata?.full_name ||
                          "Welcome to Notica"
                        : "A space that’s yours."}
                    </Text>
                    <Text style={s.profileSubtitle}>
                      {authUser?.email ?? "Sign in to keep your account close."}
                    </Text>
                  </View>
                  {authUser ? (
                    <View style={s.accountCard}>
                      <View style={s.accountStatus}>
                        <View style={s.accountStatusDot} />
                        <Text style={s.accountStatusText}>
                          ACCOUNT CONNECTED
                        </Text>
                      </View>
                      <Text style={s.accountInfoLabel}>SIGNED IN AS</Text>
                      <Text style={s.accountEmail}>{authUser.email}</Text>
                      <Pressable onPress={signOut} style={s.signOutButton}>
                        <Icon name="log-out" size={15} color={COLORS.green} />
                        <Text style={s.signOutText}>Sign out</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <Pressable
                        onPress={signInWithGoogle}
                        disabled={authBusy}
                        style={s.googleButton}
                      >
                        {authBusy ? (
                          <ActivityIndicator size="small" color={COLORS.ink} />
                        ) : (
                          <Text style={s.googleG}>G</Text>
                        )}
                        <Text style={s.googleButtonText}>
                          Continue with Google
                        </Text>
                      </Pressable>
                      <View style={s.orRow}>
                        <View style={s.orLine} />
                        <Text style={s.orText}>OR WITH EMAIL</Text>
                        <View style={s.orLine} />
                      </View>
                      <View style={s.accountTabs}>
                        <Pressable
                          onPress={() => {
                            setAccountMode("signup");
                            setAuthMessage("");
                          }}
                          style={[
                            s.accountTab,
                            accountMode === "signup" && s.accountTabActive,
                            darkMode && accountMode === "signup" && { backgroundColor: "#35463A" },
                          ]}
                        >
                          <Text
                            style={[
                              s.accountTabText,
                              accountMode === "signup" &&
                                s.accountTabTextActive,
                            ]}
                          >
                            Create account
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            setAccountMode("login");
                            setAuthMessage("");
                          }}
                          style={[
                            s.accountTab,
                            accountMode === "login" && s.accountTabActive,
                            darkMode && accountMode === "login" && { backgroundColor: "#35463A" },
                          ]}
                        >
                          <Text
                            style={[
                              s.accountTabText,
                              accountMode === "login" && s.accountTabTextActive,
                            ]}
                          >
                            Log in
                          </Text>
                        </Pressable>
                      </View>
                      {accountMode === "signup" ? (
                        <>
                          <Text style={s.inputLabel}>YOUR NAME</Text>
                          <TextInput
                            value={accountName}
                            onChangeText={setAccountName}
                            placeholder="How should we call you?"
                            placeholderTextColor={COLORS.muted}
                            style={s.accountInput}
                            autoCapitalize="words"
                            returnKeyType="next"
                          />
                        </>
                      ) : null}
                      <Text style={s.inputLabel}>EMAIL ADDRESS</Text>
                      <TextInput
                        value={accountEmail}
                        onChangeText={setAccountEmail}
                        placeholder="you@example.com"
                        placeholderTextColor={COLORS.muted}
                        style={s.accountInput}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        textContentType="emailAddress"
                        returnKeyType="next"
                      />
                      <Text style={s.inputLabel}>PASSWORD</Text>
                      <TextInput
                        value={accountPassword}
                        onChangeText={setAccountPassword}
                        placeholder="At least 6 characters"
                        placeholderTextColor={COLORS.muted}
                        style={s.accountInput}
                        secureTextEntry
                        textContentType={
                          accountMode === "signup" ? "newPassword" : "password"
                        }
                        returnKeyType="done"
                        onSubmitEditing={submitAccount}
                      />
                      {authMessage ? (
                        <Text style={s.authMessage}>{authMessage}</Text>
                      ) : null}
                      <Pressable
                        onPress={submitAccount}
                        disabled={authBusy}
                        style={[s.saveTaskButton, s.accountSubmit]}
                      >
                        {authBusy ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <>
                            <Text style={s.saveTaskText}>
                              {accountMode === "signup"
                                ? "Create my account"
                                : "Log in to Notica"}
                            </Text>
                            <Icon name="arrow-right" size={16} color="#fff" />
                          </>
                        )}
                      </Pressable>
                      <Text style={s.authFootnote}>
                        Your notes stay on this device. Your Notica account
                        helps you sign in.
                      </Text>
                    </>
                  )}
                  {!supabase ? (
                    <View style={s.setupNotice}>
                      <Icon name="info" size={15} color={COLORS.green} />
                      <Text style={s.setupNoticeText}>
                        Account setup needs a Supabase project. Add the project
                        URL and publishable key to your .env file.
                      </Text>
                    </View>
                  ) : null}
                </ScrollView>
              </SafeAreaView>
            </Modal>
          </>
        )}
      </SafeAreaView>
      </DarkThemeContext.Provider>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  fill: { flex: 1 },
  header: {
    height: 57,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 20,
    borderBottomWidth: 1,
    borderColor: "rgba(234,232,225,0.7)",
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 },
  brandIcon: {
    width: 29,
    height: 29,
    backgroundColor: COLORS.pale,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  brandName: {
    color: COLORS.ink,
    fontSize: 19,
    letterSpacing: -0.8,
    fontWeight: "600",
  },
  profileButton: {
    width: 31,
    height: 31,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E9E4D8",
  },
  profileInitial: { color: COLORS.ink, fontSize: 13, fontWeight: "600" },
  homeContent: { paddingHorizontal: 24, paddingTop: 32 },
  eyebrow: {
    fontSize: 9,
    letterSpacing: 2.1,
    color: COLORS.green,
    fontWeight: "700",
    marginBottom: 13,
  },
  greeting: {
    fontSize: 39,
    letterSpacing: -1.9,
    lineHeight: 43,
    color: COLORS.ink,
    fontWeight: "500",
  },
  greetingSub: {
    fontSize: 13,
    color: COLORS.secondary,
    marginTop: 10,
    marginBottom: 23,
    height: 36,
    textAlignVertical: "center",
  },
  searchBox: {
    height: 46,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.68)",
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: { flex: 1, color: COLORS.ink, fontSize: 12 },
  filterRow: { flexDirection: "row", gap: 8, marginTop: 15 },
  filterChip: {
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 30,
    backgroundColor: "#EFEEE9",
  },
  filterActive: { backgroundColor: COLORS.green },
  filterText: { color: COLORS.secondary, fontSize: 11, fontWeight: "500" },
  filterTextActive: { color: "#fff" },
  section: { marginTop: 29 },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 13,
  },
  sectionTitle: {
    fontSize: 18,
    letterSpacing: -0.5,
    fontWeight: "600",
    color: COLORS.ink,
  },
  sectionHint: { marginTop: 3, color: COLORS.secondary, fontSize: 11 },
  addSmall: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    backgroundColor: COLORS.pale,
    borderRadius: 9,
  },
  addSmallText: { color: COLORS.green, fontSize: 10, fontWeight: "600" },
  taskCard: {
    position: "relative",
    borderRadius: 14,
    backgroundColor: COLORS.card,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: "rgba(234,232,225,0.8)",
  },
  taskRow: {
    minHeight: 53,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  finishedFolderHead: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderColor: COLORS.line,
  },
  finishedFolderTitle: { flex: 1, color: COLORS.green, fontSize: 11, fontWeight: "600" },
  finishedFolderCount: { color: COLORS.secondary, fontSize: 10 },
  rowDivider: { borderTopWidth: 1, borderColor: "#F0EFEA" },
  checkbox: {
    width: 17,
    height: 17,
    borderWidth: 1.4,
    borderColor: "#CFCEC6",
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxDone: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  taskInfo: { flex: 1, paddingVertical: 10 },
  taskName: { color: COLORS.ink, fontSize: 11, fontWeight: "500" },
  taskDone: { color: COLORS.muted, textDecorationLine: "line-through" },
  dueRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 5 },
  dueText: { fontSize: 9, color: COLORS.green },
  taskMore: { padding: 6 },
  taskDropdown: {
    position: "absolute",
    top: 42,
    right: 4,
    minWidth: 148,
    zIndex: 20,
    elevation: 8,
    backgroundColor: COLORS.card,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  taskDropdownItem: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 12,
  },
  taskDropdownText: { color: COLORS.ink, fontSize: 12 },
  flashcardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  flashcardDropdown: {
    position: "absolute",
    top: 42,
    right: 10,
    minWidth: 148,
    zIndex: 30,
    elevation: 10,
    backgroundColor: COLORS.card,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },
  emptyText: { paddingVertical: 19, color: COLORS.secondary, fontSize: 12 },
  noteGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  noteCard: {
    width: "48%",
    minHeight: 149,
    borderRadius: 14,
    padding: 13,
    justifyContent: "space-between",
  },
  noteCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  pinnedLabel: {
    fontSize: 7,
    letterSpacing: 1.2,
    color: COLORS.green,
    fontWeight: "700",
  },
  noteTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "600",
    letterSpacing: -0.25,
    color: COLORS.ink,
    marginTop: 13,
  },
  noteExcerpt: { marginTop: 5, fontSize: 10, lineHeight: 15, color: "#6F6D65" },
  noteFoot: {
    borderTopWidth: 1,
    borderColor: "rgba(80,90,70,0.12)",
    marginTop: 12,
    paddingTop: 9,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  noteDate: { color: "#85847B", fontSize: 9 },
  emptyNotes: {
    minHeight: 85,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.6)",
    gap: 7,
  },
  bottomBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 69,
    backgroundColor: "rgba(250,249,246,0.98)",
    borderTopWidth: 1,
    borderColor: COLORS.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 5,
  },
  navItem: { flex: 1, alignItems: "center", gap: 4 },
  navCenterSlot: { width: 44 },
  centerFabWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  navLabel: { color: COLORS.secondary, fontSize: 9 },
  navActive: { color: COLORS.green, fontWeight: "600", fontSize: 9 },
  centerFab: {
    width: 43,
    height: 43,
    borderRadius: 15,
    backgroundColor: COLORS.green,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -22,
    shadowColor: COLORS.green,
    shadowOpacity: 0.18,
    shadowRadius: 7,
    elevation: 4,
  },
  editorTop: {
    height: 56,
    paddingHorizontal: 18,
    flexDirection: "row",
    justifyContent: "flex-start",
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: COLORS.line,
  },
  noteDropdown: {
    position: "absolute",
    top: 48,
    right: 10,
    minWidth: 160,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: 5,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  noteActionPopup: {
    width: "100%",
    maxWidth: 360,
    alignSelf: "center",
    backgroundColor: COLORS.bg,
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  noteDropdownItem: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  noteDropdownText: { color: COLORS.ink, fontSize: 13, fontWeight: "500" },
  iconButton: {
    width: 37,
    height: 37,
    alignItems: "center",
    justifyContent: "center",
  },
  savedText: { color: COLORS.secondary, fontSize: 10 },
  editorContent: { paddingHorizontal: 23, paddingTop: 28, paddingBottom: 85 },
  formatBar: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  richToolbar: { flex: 1, height: 54, backgroundColor: "transparent" },
  richToolbarActions: { height: 54, flexGrow: 1 },
  formatButton: { minWidth: 36, height: 36, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  formatButtonActive: { backgroundColor: COLORS.pale, borderWidth: 1, borderColor: COLORS.green },
  formatLabel: { color: COLORS.ink, fontSize: 14, fontWeight: "600" },
  formatLabelActive: { color: COLORS.green, fontWeight: "800" },
  formatDivider: { width: 1, height: 22, backgroundColor: COLORS.line, marginHorizontal: 4 },
  checkboxBlock: { flexDirection: "row", alignItems: "center", gap: 8 },
  noteCheckbox: { padding: 5 },
  graphValueCell: { flex: 1, flexDirection: "row", alignItems: "center" },
  removeGraphValue: { position: "absolute", right: 0, top: -8, padding: 2 },
  titleInput: {
    fontSize: 29,
    lineHeight: 36,
    fontWeight: "600",
    letterSpacing: -1,
    color: COLORS.ink,
    minHeight: 43,
    padding: 0,
    marginBottom: 20,
  },
  bodyInput: {
    fontSize: 15,
    color: "#55544D",
    lineHeight: 25,
    minHeight: 170,
    padding: 0,
  },
  richTextEditor: { width: "100%", minHeight: 170, backgroundColor: COLORS.bg },
  block: { marginBottom: 20 },
  noteImage: {
    width: "100%",
    height: 220,
    borderRadius: 12,
    backgroundColor: COLORS.line,
  },
  blockLabel: {
    fontSize: 9,
    letterSpacing: 1.5,
    fontWeight: "700",
    color: COLORS.secondary,
    marginBottom: 9,
  },
  table: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: COLORS.card,
  },
  tableRow: { flexDirection: "row" },
  tableCell: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 11,
    color: COLORS.ink,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.line,
  },
  tableHeaderCell: { backgroundColor: "#F2F1EC", fontWeight: "600" },
  addRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 9 },
  addRowText: { color: COLORS.green, fontSize: 11 },
  graphCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 12,
    padding: 8,
  },
  graphCaption: {
    color: COLORS.secondary,
    fontSize: 10,
    textAlign: "center",
    marginBottom: 5,
  },
  insertButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    height: 35,
    borderRadius: 10,
    borderColor: COLORS.line,
    borderWidth: 1,
  },
  insertText: { color: COLORS.secondary, fontSize: 11 },
  modalShade: {
    flex: 1,
    backgroundColor: "rgba(27,29,25,0.27)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingHorizontal: 23,
    paddingTop: 12,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 34,
    height: 4,
    borderRadius: 4,
    backgroundColor: "#D8D6CF",
    marginBottom: 20,
  },
  sheetTitle: {
    fontSize: 22,
    fontWeight: "600",
    letterSpacing: -0.7,
    color: COLORS.ink,
  },
  sheetSub: {
    fontSize: 12,
    color: COLORS.secondary,
    marginTop: 5,
    marginBottom: 20,
  },
  taskInput: {
    height: 49,
    borderRadius: 11,
    paddingHorizontal: 13,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    fontSize: 13,
    color: COLORS.ink,
  },
  dueLabel: {
    marginTop: 20,
    marginBottom: 9,
    fontSize: 9,
    letterSpacing: 1.5,
    color: COLORS.secondary,
    fontWeight: "700",
  },
  dueOptions: { flexDirection: "row", gap: 8 },
  dueOption: {
    height: 37,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  dueOptionActive: { backgroundColor: COLORS.pale, borderColor: "#CAD5C9" },
  dueOptionText: { fontSize: 11, color: COLORS.secondary },
  dueOptionTextActive: { color: COLORS.green, fontWeight: "600" },
  saveTaskButton: {
    height: 48,
    borderRadius: 12,
    marginTop: 22,
    backgroundColor: COLORS.green,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  saveTaskText: { fontSize: 12, fontWeight: "600", color: "#fff" },
  insertRow: {
    height: 63,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderColor: COLORS.line,
  },
  insertIcon: {
    width: 36,
    height: 36,
    backgroundColor: COLORS.pale,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  insertLabel: { fontSize: 12, fontWeight: "600", color: COLORS.ink },
  insertSub: { fontSize: 10, color: COLORS.secondary, marginTop: 3 },
  profileSafe: { flex: 1, backgroundColor: COLORS.bg },
  profileHeader: {
    height: 56,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderColor: COLORS.line,
  },
  profileHeaderTitle: { fontSize: 15, fontWeight: "600", color: COLORS.ink },
  profileContent: { paddingHorizontal: 25, paddingTop: 28, paddingBottom: 40 },
  profileHero: { alignItems: "center", marginBottom: 26 },
  profileAvatar: {
    width: 70,
    height: 70,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.pale,
    marginBottom: 14,
  },
  profileAvatarText: { color: COLORS.green, fontSize: 28, fontWeight: "600" },
  profileTitle: {
    fontSize: 24,
    letterSpacing: -0.8,
    color: COLORS.ink,
    fontWeight: "600",
  },
  profileSubtitle: { color: COLORS.secondary, fontSize: 12, marginTop: 6 },
  googleButton: {
    height: 49,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleG: { color: "#4285F4", fontSize: 17, fontWeight: "700" },
  googleButtonText: { color: COLORS.ink, fontSize: 12, fontWeight: "600" },
  orRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 22,
  },
  orLine: { flex: 1, height: 1, backgroundColor: COLORS.line },
  orText: {
    color: COLORS.muted,
    fontSize: 9,
    letterSpacing: 1.3,
    fontWeight: "600",
  },
  accountTabs: {
    flexDirection: "row",
    backgroundColor: "#EFEEE9",
    borderRadius: 10,
    padding: 3,
    marginBottom: 20,
  },
  accountTab: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  accountTabActive: { backgroundColor: COLORS.card },
  accountTabText: { color: COLORS.secondary, fontSize: 11 },
  accountTabTextActive: { color: COLORS.ink, fontWeight: "600" },
  inputLabel: {
    color: COLORS.secondary,
    fontSize: 9,
    letterSpacing: 1.25,
    fontWeight: "700",
    marginBottom: 7,
    marginTop: 12,
  },
  accountInput: {
    height: 47,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    color: COLORS.ink,
    fontSize: 12,
  },
  authMessage: {
    color: COLORS.green,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 12,
  },
  accountSubmit: { marginTop: 17 },
  authFootnote: {
    textAlign: "center",
    color: COLORS.secondary,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 16,
  },
  setupNotice: {
    flexDirection: "row",
    gap: 9,
    alignItems: "flex-start",
    padding: 12,
    backgroundColor: COLORS.pale,
    borderRadius: 11,
    marginTop: 20,
  },
  setupNoticeText: {
    flex: 1,
    color: COLORS.green,
    fontSize: 10,
    lineHeight: 15,
  },
  accountCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 17,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  accountStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 23,
  },
  accountStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.green,
  },
  accountStatusText: {
    color: COLORS.green,
    fontSize: 9,
    letterSpacing: 1.1,
    fontWeight: "700",
  },
  accountInfoLabel: {
    color: COLORS.secondary,
    fontSize: 9,
    letterSpacing: 1.2,
    fontWeight: "600",
  },
  accountEmail: { color: COLORS.ink, fontSize: 14, marginTop: 6 },
  signOutButton: {
    marginTop: 22,
    height: 39,
    borderRadius: 9,
    backgroundColor: COLORS.pale,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  signOutText: { color: COLORS.green, fontSize: 11, fontWeight: "600" },
});

