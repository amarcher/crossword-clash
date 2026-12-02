import { SoloSaveNotice } from "../components/SoloSaveNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { AuthProvider } from "../contexts/AuthContext";
import { AccountProvider } from "../contexts/AccountContext";
import { GameProvider } from "../contexts/GameContext";
import { MultiplayerProvider } from "../contexts/MultiplayerContext";
import { FriendsProvider } from "../contexts/FriendsContext";
import { InviteBanner } from "../components/Friends";
import { PushEffects } from "../components/Push";
import { extractPuzzleFromUrl, hasImportHash } from "../lib/puzzleUrl";
import { useGame } from "../contexts/GameContext";
import { useMultiplayerContext } from "../contexts/MultiplayerContext";
import { useFriends } from "../contexts/FriendsContext";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { buttonClass } from "../components/ui/buttonStyles";
import { useAuth } from "../contexts/AuthContext";
import { loadMpSession, clearMpSession, saveMpSession, isRecentMpSession } from "../lib/sessionPersistence";
import { rejoinGame } from "../lib/puzzleService";
import { ToastViewport } from "../components/ToastViewport";
import { usePageViews } from "../hooks/usePageViews";
import { startAppLinks } from "../lib/appLinks";
import { DialogOutlet } from "../components/RouteDialog";
import { MenuScreen } from "../screens/MenuScreen";
import { Presence } from "../components/ui";

/**
 * Inner component that handles routing side effects:
 * - #puzzle= hash detection
 * - ?join= query param redirect
 * - multiplayer session rejoin redirect
 * - room closed redirect
 * - new_game broadcast redirect
 * - game_started transition
 */
export function RoutingEffects({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const game = useGame();
  const mp = useMultiplayerContext();
  // A closed room's invite must not keep its Join / Can't now: the lists
  // only refetch on a nudge or a tab wake otherwise (the invite row answers
  // the room's status, so a refetch is what turns it "closed").
  const refreshFriends = useFriends().refresh;
  const [showRoomClosedModal, setShowRoomClosedModal] = useState(false);
  usePageViews();

  // Handle #puzzle= hash changes
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.startsWith("#puzzle=")) {
        const puzzle = extractPuzzleFromUrl();
        if (puzzle) {
          game.setUrlPuzzle(puzzle);
          navigate("/puzzle-ready");
        }
      } else if (hasImportHash()) {
        game.setImportFailed(false);
        navigate("/importing");
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [navigate, game]);

  // Links opened into the apps (universal links / App Links): a room's QR
  // code or invite lands on the join screen, a challenge or community link
  // on its page; a puzzle payload goes through the hash listener above.
  useEffect(
    () =>
      startAppLinks((target) => {
        if (target.kind === "hash") window.location.hash = target.hash;
        else navigate(target.to);
      }),
    [navigate],
  );

  // When host closes the room: show explanatory modal to non-hosts before
  // teleporting them to the menu. Hosts navigate themselves via their UI;
  // we only pop the modal for players who didn't initiate the close.
  // Session is preserved until the user acknowledges, so a refresh during
  // the modal does not strand them.
  useEffect(() => {
    if (mp.isRoomClosed && !mp.isHost) {
      setShowRoomClosedModal(true);
    }
  }, [mp.isRoomClosed, mp.isHost]);

  const dismissRoomClosed = useCallback(() => {
    setShowRoomClosedModal(false);
    game.reset();
    game.setGameId(null);
    game.setIsMultiplayer(false);
    localStorage.removeItem("crossword-clash-solo");
    clearMpSession();
    void refreshFriends();
    navigate("/menu");
  }, [game, navigate, refreshFriends]);

  // Host's own room close still navigates immediately (host owns the action).
  useEffect(() => {
    if (mp.isRoomClosed && mp.isHost) {
      game.reset();
      game.setGameId(null);
      game.setIsMultiplayer(false);
      localStorage.removeItem("crossword-clash-solo");
      clearMpSession();
      void refreshFriends();
      navigate("/menu");
    }
  }, [mp.isRoomClosed, mp.isHost, game, navigate, refreshFriends]);

  // Handle new_game broadcast for non-host players: once per room. The
  // rejoin screen inserts this player's row in the new game (under the name
  // they typed, from the session) and only then switches the game id, so the
  // room hook subscribes to a game whose row it can track presence from.
  // Switching the id here first made the hook hydrate before the row existed,
  // which left the player out of everyone's roster; and with the whole game
  // context in the dependencies the effect re-ran on every render while the
  // id stayed set, bouncing the player back to /rejoin.
  const handledNewGame = useRef<string | null>(null);
  useEffect(() => {
    if (!mp.newGameId || mp.isHost || handledNewGame.current === mp.newGameId) return;
    handledNewGame.current = mp.newGameId;
    saveMpSession({ gameId: mp.newGameId, shareCode: mp.shareCode, displayName: game.displayName });
    navigate("/rejoin");
  }, [mp.newGameId, mp.isHost, mp.shareCode, game.displayName, navigate]);

  return (
    <>
      {children}
      <Presence>{showRoomClosedModal && <RoomClosedModal onDismiss={dismissRoomClosed} />}</Presence>
    </>
  );
}

function RoomClosedModal({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, onDismiss);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-closed-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="ov-scrim absolute inset-0" onClick={onDismiss} />
      <div ref={panelRef} className="ov-dialog relative z-10 w-full max-w-sm rounded-3xl bg-surface p-6 text-center shadow-overlay sm:p-8">
        <h2 id="room-closed-title" className="mb-2 font-display text-xl font-bold text-ink">
          {t("lobby.roomClosedTitle")}
        </h2>
        <p className="mb-6 text-muted">{t("lobby.roomClosedNotice")}</p>
        <button onClick={onDismiss} className={buttonClass("primary", "lg", "w-full")}>
          {t("lobby.roomClosedAction")}
        </button>
      </div>
    </div>
  );
}

/**
 * Rejoin handler component - handles the /rejoin route logic.
 * This lives here instead of in the screen because it needs to run
 * as a side effect that triggers navigation.
 */
export function useRejoinEffect() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const game = useGame();

  useEffect(() => {
    if (!user) return;
    const session = loadMpSession();
    if (!session) {
      navigate("/", { replace: true });
      return;
    }

    // The rejoin screen's "Back to menu" unmounts this: an answer that lands
    // afterwards must not drag the player back into the room.
    let live = true;
    rejoinGame(session.gameId, user.id, session.displayName).then((result) => {
      if (!live) return;
      if (!result) {
        clearMpSession();
        navigate("/", { replace: true });
        return;
      }

      // A room that never started is only worth walking back into when the
      // player was in it recently; an hour-old lobby on launch is the stale
      // room they closed the app on, not the game they want to play.
      if (result.status === "waiting" && !isRecentMpSession(session)) {
        clearMpSession();
        game.setGameId(null);
        game.setIsMultiplayer(false);
        navigate("/", { replace: true });
        return;
      }

      game.loadPuzzle(result.puzzle);
      if (result.cells && Object.keys(result.cells).length > 0) {
        const cellScore = Object.values(result.cells).filter((c: { correct: boolean }) => c.correct).length;
        game.dispatch({ type: "HYDRATE_CELLS", cells: result.cells, score: cellScore });
      }
      // A room reached through a `new_game` broadcast is a fresh race: the
      // last finish's dismissed modal must not hide this one.
      game.setCompletionModalDismissed(false);

      game.setGameId(result.gameId);
      game.setIsMultiplayer(true);

      if (result.status === "waiting") {
        navigate(`/lobby/${result.gameId}`, { replace: true });
      } else {
        navigate(`/play/${result.gameId}`, { replace: true });
      }
    });
    return () => {
      live = false;
    };
  }, [user, game, navigate]);
}

export function RootLayout() {
  return (
    <AuthProvider>
      <AccountProvider>
        <GameProvider>
          <MultiplayerProvider>
            <FriendsProvider>
              <RoutingEffects>
                {/* The page, and on wide windows a dialog route over it (a cold load: over the menu). */}
                <DialogOutlet fallback={<MenuScreen />} />
                  <SoloSaveNotice />
              </RoutingEffects>
              <InviteBanner />
              <PushEffects />
              <ToastViewport />
            </FriendsProvider>
          </MultiplayerProvider>
        </GameProvider>
      </AccountProvider>
    </AuthProvider>
  );
}
