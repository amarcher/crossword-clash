import { shareOrigin } from "../lib/shareOrigin";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useNavigate } from "react-router";
import { useSupabase } from "../hooks/useSupabase";
import { usePuzzle } from "../hooks/usePuzzle";
import { useMultiplayer } from "../hooks/useMultiplayer";
import { useSpeechSettings } from "../hooks/useSpeechSettings";
import { useNarrator, type NarratorPausedReason } from "../hooks/useNarrator";
import { useClueAnnouncer } from "../hooks/useClueAnnouncer";
import {
  uploadPuzzle,
  createGame,
  createNextGame,
  rejoinGame,
} from "../lib/puzzleService";
import { loadHostSession, saveHostSession, clearHostSession } from "../lib/sessionPersistence";
import { extractPuzzleFromUrl, hasImportHash } from "../lib/puzzleUrl";
import {
  getCompletedClues,
  getCompletedCluesByPlayer,
  countCluesPerPlayer,
  getNewlyCompletedClues,
  getClueForCell,
} from "../lib/gridUtils";
import {
  buildClueCompletedEvent,
  buildLeadChangeEvent,
  buildWrongLetterEvent,
  buildNearMissEvent,
  buildStallEvent,
} from "../lib/narrator/events";
import { tStatic } from "../i18n/i18n";
import { useConfirm } from "../components/ConfirmDialog";
import { usePageViews } from "../hooks/usePageViews";
import { track } from "../lib/analytics";
import { createContext, useContext } from "react";
import type { Puzzle, CellState } from "../types/puzzle";
import type { Player, GameSettings } from "../types/game";
import type { PlayerResult } from "../components/CompletionModal";
import type { SpeechSettings } from "../hooks/useSpeechSettings";
import type { PuzzleAction } from "../hooks/usePuzzle";
import type { AgentGameEvent, NarratorEngine } from "../lib/narrator/types";
import { useTransitionNavigate } from "../hooks/useTransitionNavigate";

export interface HostContextValue {
  // Auth
  user: ReturnType<typeof useSupabase>["user"];

  // Puzzle state
  puzzle: Puzzle | null;
  playerCells: Record<string, CellState>;
  selectedCell: { row: number; col: number } | null;
  highlightedCells: Set<string>;
  score: number;
  totalWhiteCells: number;
  dispatch: React.Dispatch<PuzzleAction>;
  loadPuzzle: (puzzle: Puzzle) => void;
  selectCell: (row: number, col: number) => void;

  // Host-specific
  gameId: string | null;
  urlPuzzle: Puzzle | null;
  setUrlPuzzle: (p: Puzzle | null) => void;
  importFailed: boolean;
  setImportFailed: (v: boolean) => void;
  wrongAnswerTimeout: number;
  setWrongAnswerTimeout: (v: number) => void;
  completionModalDismissed: boolean;
  setCompletionModalDismissed: (v: boolean) => void;

  // Multiplayer
  multiplayer: {
    claimCell: (row: number, col: number, letter: string) => void;
    broadcastWrongLetter: (
      row: number,
      col: number,
      expected: string,
      attempted: string,
      direction: "across" | "down",
    ) => void;
    startGame: (settings?: GameSettings) => Promise<void>;
    startsAtMs: number | null;
    beginStart: () => void;
    cancelStart: () => void;
    closeRoom: () => Promise<void>;
    broadcastNewGame: (newGameId: string) => void;
    leaveGame: () => Promise<void>;
    players: Player[];
    gameStatus: "waiting" | "active" | "completed";
    gameSettings: GameSettings;
    isHost: boolean;
    shareCode: string | null;
    isRoomClosed: boolean;
    newGameId: string | null;
    hydrated: boolean;
    raceStartedAt: number | null;
  };

  // TTS
  tts: SpeechSettings;

  // Narrator
  narrator: {
    isConnected: boolean;
    connectionError: string | null;
    currentEngine: NarratorEngine;
    requestedEngine: NarratorEngine;
    budgetExhausted: boolean;
    pausedReason: NarratorPausedReason | null;
  };

  // Derived
  playerColorMap: Record<string, string>;
  completedClues: Set<string>;
  completedCluesByPlayer: Map<string, { playerId: string }>;
  clueCountsByPlayer: Map<string, number>;
  scoreByPlayer: Map<string, number>;
  multiplayerPlayers: (Player & { score: number })[];
  playerResults: PlayerResult[];
  isComplete: boolean;
  showCompletionModal: boolean;
  joinUrl: string | null;

  // Handlers
  handlePuzzleLoaded: (p: Puzzle, fileBuffer?: ArrayBuffer) => Promise<void>;
  handleStartGame: () => Promise<void>;
  handleCloseRoom: () => Promise<void>;
  /** "Next puzzle, same room": the TV importer, which reuses the share code (createNextGame). */
  handleNewPuzzle: () => void;
  handleBackToMenu: () => void;
}

const HostContext = createContext<HostContextValue | null>(null);

export function useHostContext(): HostContextValue {
  const ctx = useContext(HostContext);
  if (!ctx) throw new Error("useHostContext must be used within HostLayout");
  return ctx;
}

export function HostLayout() {
  const navigate = useTransitionNavigate();
  // A puzzle arriving in the page hash stays a plain navigation.
  const arrive = useNavigate();
  const confirm = useConfirm();
  usePageViews();
  const { user } = useSupabase();
  const {
    puzzle,
    playerCells,
    selectedCell,
    highlightedCells,
    score,
    totalWhiteCells,
    dispatch,
    loadPuzzle,
    selectCell,
  } = usePuzzle();

  const tts = useSpeechSettings();

  const hostSession = useMemo(() => loadHostSession(), []);

  const [urlPuzzle, setUrlPuzzle] = useState<Puzzle | null>(() =>
    window.location.hash.startsWith("#puzzle=") ? extractPuzzleFromUrl() : null,
  );

  const [gameId, setGameId] = useState<string | null>(() => hostSession?.gameId ?? null);
  const [completionModalDismissed, setCompletionModalDismissed] = useState(false);
  const [importFailed, setImportFailed] = useState(false);
  const [wrongAnswerTimeout, setWrongAnswerTimeout] = useState(0);

  const fileBufferRef = useRef<ArrayBuffer | null>(null);
  const playerCellsRef = useRef(playerCells);
  playerCellsRef.current = playerCells;
  const playersRef = useRef<{ userId: string; displayName: string }[]>([]);
  const narratorSendEventRef = useRef<((event: AgentGameEvent) => void) | null>(null);
  const previousLeaderRef = useRef<string | null>(null);
  const totalWhiteCellsRef = useRef(totalWhiteCells);
  totalWhiteCellsRef.current = totalWhiteCells;
  // Tracks how many wrong letters were attempted at each cell key ("row,col"),
  // across all players. Reset to 0 on successful claim so NEAR_MISS only fires
  // when *this* attempt streak ended in success.
  const wrongCountByCellRef = useRef<Map<string, number>>(new Map());

  const handleCellClaimed = useCallback(
    (row: number, col: number, _letter: string, playerId: string) => {
      if (!puzzle) return;
      const cellKey = `${row},${col}`;
      const wrongStreak = wrongCountByCellRef.current.get(cellKey) ?? 0;
      wrongCountByCellRef.current.delete(cellKey);

      // Fire NEAR_MISS *before* any clue completion event so the narrator
      // colors the moment ("close call!") before announcing the score.
      if (wrongStreak >= 1 && tts.narratorEngine !== null && narratorSendEventRef.current) {
        const player = playersRef.current.find((p) => p.userId === playerId);
        const playerName = player?.displayName ?? "Unknown";
        const acrossClue = getClueForCell(puzzle, row, col, "across");
        const downClue = getClueForCell(puzzle, row, col, "down");
        const clueNumber = acrossClue?.number ?? downClue?.number ?? 0;
        if (clueNumber > 0) {
          narratorSendEventRef.current(
            buildNearMissEvent(playerName, clueNumber, wrongStreak),
          );
        }
      }

      const completed = getNewlyCompletedClues(puzzle, playerCellsRef.current, row, col);

      if (tts.narratorEngine !== null && narratorSendEventRef.current && completed.length > 0) {
        // Cell-based scores so narrator output matches the on-screen scoreboard.
        const cellCounts = new Map<string, number>();
        for (const c of Object.values(playerCellsRef.current)) {
          if (c.correct && c.playerId) {
            cellCounts.set(c.playerId, (cellCounts.get(c.playerId) ?? 0) + 1);
          }
        }
        const totalCells = totalWhiteCellsRef.current;
        const playerScores = playersRef.current.map((p) => ({
          name: p.displayName,
          score: cellCounts.get(p.userId) ?? 0,
        }));

        for (const clue of completed) {
          const player = playersRef.current.find((p) => p.userId === playerId);
          const playerName = player?.displayName ?? "Unknown";
          narratorSendEventRef.current(
            buildClueCompletedEvent(
              playerName,
              clue.number,
              clue.direction,
              clue.text,
              clue.answer,
              playerScores,
              totalCells,
            ),
          );
        }

        // Lead-change detection
        const sorted = [...playerScores].sort((a, b) => b.score - a.score);
        const currentLeader = sorted[0]?.score > 0 && sorted[0].score > (sorted[1]?.score ?? 0)
          ? sorted[0].name
          : null;
        if (
          currentLeader &&
          previousLeaderRef.current &&
          currentLeader !== previousLeaderRef.current
        ) {
          narratorSendEventRef.current(
            buildLeadChangeEvent(
              currentLeader,
              previousLeaderRef.current,
              playerScores,
              totalCells,
            ),
          );
        }
        previousLeaderRef.current = currentLeader;
      }
      // Per-clue spoken announcements live in useClueAnnouncer (below) so
      // they share the rate-cap / dedupe machinery with future surfaces.
    },
    [puzzle, tts.narratorEngine],
  );

  const handleWrongLetter = useCallback(
    (
      row: number,
      col: number,
      expected: string,
      attempted: string,
      direction: "across" | "down",
      playerId: string,
    ) => {
      if (!puzzle) return;
      const cellKey = `${row},${col}`;
      const newCount = (wrongCountByCellRef.current.get(cellKey) ?? 0) + 1;
      wrongCountByCellRef.current.set(cellKey, newCount);

      if (tts.narratorEngine === null || !narratorSendEventRef.current) return;
      const clue = getClueForCell(puzzle, row, col, direction);
      if (!clue) return;
      const player = playersRef.current.find((p) => p.userId === playerId);
      const playerName = player?.displayName ?? "Unknown";
      narratorSendEventRef.current(
        buildWrongLetterEvent(
          playerName,
          clue.number,
          direction,
          expected,
          attempted,
          newCount,
        ),
      );
    },
    [puzzle, tts.narratorEngine],
  );

  const multiplayer = useMultiplayer(
    gameId && puzzle && user
      ? {
          gameId,
          userId: user.id,
          puzzle,
          dispatch,
          playerCells,
          totalWhiteCells,
          spectator: true,
          onCellClaimed: handleCellClaimed,
          onWrongLetter: handleWrongLetter,
        }
      : {
          gameId: "",
          userId: "",
          puzzle: { cells: [] },
          dispatch: () => {},
          playerCells: {},
          totalWhiteCells: 0,
        },
  );

  playersRef.current = multiplayer.players;

  // Narrator — cell-based scores so the LLM hears the same numbers as the
  // on-screen scoreboard. (Matches DB players.score, which the claim_cell
  // RPC also increments per cell.)
  const narratorPlayerScores = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of Object.values(playerCells)) {
      if (c.correct && c.playerId) {
        counts.set(c.playerId, (counts.get(c.playerId) ?? 0) + 1);
      }
    }
    return multiplayer.players.map((p) => ({
      name: p.displayName,
      score: counts.get(p.userId) ?? 0,
    }));
  }, [playerCells, multiplayer.players]);

  const narrator = useNarrator({
    narratorEngine: tts.narratorEngine,
    ttsEngine: tts.engine,
    voiceName: tts.voiceName,
    rate: tts.rate,
    pitch: tts.pitch,
    elevenLabsVoiceId: tts.elevenLabsVoiceId,
    enabled: tts.elevenLabsAvailable && !tts.muted,
    gameStatus: multiplayer.gameStatus,
    isRoomClosed: multiplayer.isRoomClosed,
    players: multiplayer.players,
    puzzle,
    playerScores: narratorPlayerScores,
    totalScore: totalWhiteCells,
    gameId,
  });

  narratorSendEventRef.current = narrator.sendEvent;

  // Optional per-clue audio announcer. Off by default; only fires when
  // the user has explicitly enabled `spokenEvents` AND no AI narrator is
  // active (the narrator handles its own commentary).
  useClueAnnouncer({
    puzzle,
    playerCells,
    players: multiplayer.players,
    speak: tts.speak,
    enabled: tts.spokenEvents && tts.narratorEngine === null && !tts.muted,
  });

  // STALL: 45s without any cell claim during an active game emits a
  // narrator-prompting event so the gameshow host can fill dead air.
  // The effect re-arms the timer on every playerCells change, so steady
  // play never trips it.
  useEffect(() => {
    if (multiplayer.gameStatus !== "active" || tts.narratorEngine === null) return;
    const STALL_MS = 45_000;
    const timer = setTimeout(() => {
      if (!narratorSendEventRef.current) return;
      const sorted = [...narratorPlayerScores].sort((a, b) => b.score - a.score);
      const leader = sorted[0]?.score > 0 ? sorted[0].name : null;
      narratorSendEventRef.current(buildStallEvent(STALL_MS / 1000, leader));
    }, STALL_MS);
    return () => clearTimeout(timer);
  }, [playerCells, multiplayer.gameStatus, tts.narratorEngine, narratorPlayerScores]);

  // Listen for hash changes
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.startsWith("#puzzle=")) {
        const puzzle = extractPuzzleFromUrl();
        if (puzzle) {
          setUrlPuzzle(puzzle);
          arrive("/host/puzzle-ready");
        }
      } else if (hasImportHash()) {
        setImportFailed(false);
        arrive("/host/importing");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [arrive]);

  // Save host session to localStorage
  useEffect(() => {
    if (!gameId) return;
    saveHostSession({ gameId });
  }, [gameId]);

  // Handle initial routing
  useEffect(() => {
    // This runs once on mount for each condition
  }, []);

  // Rejoin host game on refresh
  useEffect(() => {
    // Only handle rejoin if we're on /host/rejoin
    // The actual rejoin screen component handles this
  }, []);

  // Transition from lobby to spectating when game starts
  useEffect(() => {
    if (multiplayer.gameStatus === "active" && gameId) {
      // Check if we're on the lobby page
      if (window.location.pathname.includes("/lobby/")) {
        navigate(`/host/spectate/${gameId}`, { replace: true });
      }
    }
  }, [multiplayer.gameStatus, gameId, navigate]);

  // Report game completion to analytics once per finished game.
  const completionReportedRef = useRef(false);
  useEffect(() => {
    if (multiplayer.gameStatus !== "completed") {
      completionReportedRef.current = false;
      return;
    }
    if (completionReportedRef.current) return;
    completionReportedRef.current = true;
    track("puzzle_completed", {
      mode: "tv",
      player_count: multiplayer.players.length,
      narrator: tts.narratorEngine ?? "none",
    });
  }, [multiplayer.gameStatus, multiplayer.players.length, tts.narratorEngine]);

  // Boot spectator view when room is closed (mirrors RootLayout pattern)
  useEffect(() => {
    if (multiplayer.isRoomClosed) {
      setGameId(null);
      clearHostSession();
      navigate("/host");
    }
  }, [multiplayer.isRoomClosed, navigate]);

  // A phone chose the room's next puzzle (the first player to join holds
  // "Next puzzle, same room"): follow it. The TV stayed on the finished game,
  // which had given up the room code, and its next pick then made a room with
  // nobody in it (Andrew, 2026-11-14).
  const followedGame = useRef<string | null>(null);
  const nextGameId = multiplayer.newGameId;
  useEffect(() => {
    if (!nextGameId || !user || nextGameId === gameId || followedGame.current === nextGameId) return;
    followedGame.current = nextGameId;
    let live = true;
    void rejoinGame(nextGameId, user.id, "", { spectator: true }).then((result) => {
      if (!live || !result) return;
      loadPuzzle(result.puzzle);
      fileBufferRef.current = null;
      setGameId(result.gameId);
      setCompletionModalDismissed(false);
      navigate(result.status === "waiting" ? `/host/lobby/${result.gameId}` : `/host/spectate/${result.gameId}`);
    });
    return () => {
      live = false;
    };
  }, [nextGameId, user, gameId, loadPuzzle, navigate]);

  const handlePuzzleLoaded = useCallback(
    async (p: Puzzle, fileBuffer?: ArrayBuffer) => {
      loadPuzzle(p);
      fileBufferRef.current = fileBuffer ?? null;

      if (!user) return;
      const puzzleId = await uploadPuzzle(p);
      if (!puzzleId) return;

      // The TV host has no player row (never `isHost`), so a live room id is the check.
      if (multiplayer.shareCode && gameId) {
        const result = await createNextGame(puzzleId, user.id, multiplayer.shareCode, {
          spectator: true,
        });
        if (result) {
          multiplayer.broadcastNewGame(result.gameId);
          setGameId(result.gameId);
          setCompletionModalDismissed(false);
          navigate(`/host/lobby/${result.gameId}`);
          return;
        }
      }

      const result = await createGame(puzzleId, user.id, {
        multiplayer: true,
        spectator: true,
      });
      if (result) {
        setGameId(result.gameId);
        setCompletionModalDismissed(false);
        navigate(`/host/lobby/${result.gameId}`);
      }
    },
    [loadPuzzle, user, multiplayer, gameId, navigate],
  );

  const handleStartGame = useCallback(async () => {
    track("game_started", {
      mode: "tv",
      player_count: multiplayer.players.length,
      lockout: wrongAnswerTimeout,
      narrator: tts.narratorEngine ?? "none",
    });
    await multiplayer.startGame({ wrongAnswerTimeoutSeconds: wrongAnswerTimeout, ...(puzzle?.ref ? { puzzleRef: puzzle.ref } : {}) });
    if (gameId) {
      navigate(`/host/spectate/${gameId}`);
    }
  }, [multiplayer, wrongAnswerTimeout, puzzle, gameId, navigate, tts.narratorEngine]);
  // Start begins the count the TV and every player watch (RoomStartGate); the game starts when it ends.
  const startRef = useRef(handleStartGame);
  startRef.current = handleStartGame;
  const startsAtMs = multiplayer.startsAtMs;
  useEffect(() => {
    if (startsAtMs === null) return;
    const id = window.setTimeout(() => void startRef.current(), Math.max(0, startsAtMs - Date.now()));
    return () => window.clearTimeout(id);
  }, [startsAtMs]);

  const handleCloseRoom = useCallback(async () => {
    const ok = await confirm({
      title: tStatic('playing.closeRoomConfirm'),
      confirmLabel: tStatic('playing.closeRoom'),
      tone: 'danger',
    });
    if (!ok) return;
    await multiplayer.closeRoom();
    setGameId(null);
    clearHostSession();
    navigate("/host");
  }, [multiplayer, navigate, confirm]);

  const handleNewPuzzle = useCallback(() => {
    setCompletionModalDismissed(true);
    navigate("/host/import");
  }, [navigate]);

  const handleBackToMenu = useCallback(() => {
    setCompletionModalDismissed(true);
    setGameId(null);
    clearHostSession();
    navigate("/host");
  }, [navigate]);

  // Derived values
  const scoreByPlayer = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of Object.values(playerCells)) {
      if (c.correct && c.playerId) {
        counts.set(c.playerId, (counts.get(c.playerId) ?? 0) + 1);
      }
    }
    return counts;
  }, [playerCells]);

  // Once the game is over the frozen record (finalStandings.ts) is the
  // roster, so a player who leaves the room keeps their colour and row on
  // the TV's grid, scoreboard and completion screen.
  const { finalStandings } = multiplayer;
  const multiplayerPlayers = useMemo(
    () =>
      finalStandings
        ? finalStandings.players.map((p) => ({
            id: p.userId,
            gameId: gameId ?? "",
            userId: p.userId,
            displayName: p.displayName,
            color: p.color,
            score: p.cellsClaimed,
            raceSeconds: p.raceSeconds,
          }))
        : multiplayer.players.map((p) => ({
            ...p,
            score: scoreByPlayer.get(p.userId) ?? 0,
          })),
    [finalStandings, gameId, multiplayer.players, scoreByPlayer],
  );

  const playerColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of finalStandings?.players ?? multiplayer.players) {
      map[p.userId] = p.color;
    }
    return map;
  }, [finalStandings, multiplayer.players]);

  const completedClues = useMemo(
    () => (puzzle ? getCompletedClues(puzzle, playerCells) : new Set<string>()),
    [puzzle, playerCells],
  );

  const completedCluesByPlayer = useMemo(
    () => (puzzle ? getCompletedCluesByPlayer(puzzle, playerCells) : new Map<string, { playerId: string }>()),
    [puzzle, playerCells],
  );

  const clueCountsByPlayer = useMemo(
    () => countCluesPerPlayer(completedCluesByPlayer),
    [completedCluesByPlayer],
  );

  const playerResults: PlayerResult[] = useMemo(
    () =>
      multiplayerPlayers.map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        color: p.color,
        cellsClaimed: p.score,
        cluesCompleted: clueCountsByPlayer.get(p.userId) ?? 0,
      })),
    [multiplayerPlayers, clueCountsByPlayer],
  );

  const isComplete = totalWhiteCells > 0 && score === totalWhiteCells;

  const showCompletionModal = multiplayer.gameStatus === "completed" && !completionModalDismissed;

  const joinUrl = multiplayer.shareCode
    ? `${shareOrigin()}/?join=${multiplayer.shareCode}`
    : null;

  const value: HostContextValue = {
    user,
    puzzle,
    playerCells,
    selectedCell,
    highlightedCells,
    score,
    totalWhiteCells,
    dispatch,
    loadPuzzle,
    selectCell,
    gameId,
    urlPuzzle,
    setUrlPuzzle,
    importFailed,
    setImportFailed,
    wrongAnswerTimeout,
    setWrongAnswerTimeout,
    completionModalDismissed,
    setCompletionModalDismissed,
    multiplayer,
    tts,
    narrator: {
      isConnected: narrator.isConnected,
      connectionError: narrator.connectionError,
      currentEngine: narrator.currentEngine,
      requestedEngine: narrator.requestedEngine,
      budgetExhausted: narrator.budgetExhausted,
      pausedReason: narrator.pausedReason,
    },
    playerColorMap,
    completedClues,
    completedCluesByPlayer,
    clueCountsByPlayer,
    scoreByPlayer,
    multiplayerPlayers,
    playerResults,
    isComplete,
    showCompletionModal,
    joinUrl,
    handlePuzzleLoaded,
    handleStartGame,
    handleCloseRoom,
    handleNewPuzzle,
    handleBackToMenu,
  };

  return (
    <HostContext.Provider value={value}>
      <Outlet />
    </HostContext.Provider>
  );
}
