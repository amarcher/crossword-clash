import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";
import { Trophy, X } from "lucide-react";
import { CrosswordGrid } from "../../components/CrosswordGrid";
import { TVLayout } from "../../components/Layout/TVLayout";
import { TVCluePanel } from "../../components/Layout/TVCluePanel";
import { TVJoinCard } from "../../components/Layout/TVJoinCard";
import { TVScoreboard } from "../../components/Layout/TVScoreboard";
import { buttonClass, Presence } from "../../components/ui";
import { CompletionModal } from "../../components/CompletionModal";
import { TTSMuteButton, TTSSettingsModal } from "../../components/TTSControls";
import { useBeforeUnload } from "../../hooks/useBeforeUnload";
import { useKeepAwake } from "../../lib/keepAwake";
import { useHostContext } from "../../layouts/HostLayout";
import { buildRoomReplay } from "../../lib/roomReplay";
import { RoomReplayDialog } from "../../components/Race/RoomReplayDialog";
import { track } from "../../lib/analytics";

export function HostSpectateScreen() {
  const { t } = useTranslation();
  const host = useHostContext();
  const {
    puzzle,
    playerCells,
    selectedCell,
    highlightedCells,
    totalWhiteCells,
    selectCell,
    multiplayer,
    tts,
    playerColorMap,
    completedClues,
    completedCluesByPlayer,
    clueCountsByPlayer,
    multiplayerPlayers,
    playerResults,
    isComplete,
    showCompletionModal,
    setCompletionModalDismissed,
    joinUrl,
    handleCloseRoom,
    handleNewPuzzle,
    handleBackToMenu,
    narrator,
  } = host;

  useBeforeUnload(multiplayer.gameStatus === "active");
  // The scoreboard on a propped-up tablet or TV stays lit for the whole game and its finish.
  useKeepAwake(true);

  // The room's replay (roomReplay.ts), for the whole room to watch on the big screen.
  const roomReplay = useMemo(
    () => (multiplayer.gameStatus === "completed" ? buildRoomReplay(playerCells, multiplayer.raceStartedAt) : null),
    [multiplayer.gameStatus, playerCells, multiplayer.raceStartedAt],
  );
  const [replayOpen, setReplayOpen] = useState(false);

  // Show a transient banner when the narrator falls back to another backend.
  // Auto-dismisses after 8s; the user can click to dismiss sooner.
  const [bannerHidden, setBannerHidden] = useState(false);
  // Budget cap reached (and any demo spent): the narrator is intentionally
  // paused. Distinguish this from an all-backends-failed exhaustion so we can
  // show a friendly "taking a break" message rather than an error.
  const budgetPaused = narrator.pausedReason !== null;
  const fellBack =
    !budgetPaused &&
    narrator.requestedEngine !== null &&
    narrator.currentEngine !== narrator.requestedEngine;
  const exhausted =
    !budgetPaused &&
    narrator.requestedEngine !== null &&
    narrator.currentEngine === null;
  useEffect(() => {
    if (!fellBack && !exhausted && !budgetPaused) return;
    setBannerHidden(false);
    // Why the host went quiet stays up until it is tapped away: after eight
    // seconds of a game nobody was looking, and the host simply stopped
    // (Andrew, 2026-11-16).
    if (budgetPaused) return;
    const timer = setTimeout(() => setBannerHidden(true), 8000);
    return () => clearTimeout(timer);
  }, [fellBack, exhausted, budgetPaused, narrator.currentEngine]);

  if (!puzzle) return <Navigate to="/host" replace />;

  if (host.multiplayer.gameStatus === "waiting" && host.multiplayer.hydrated && host.gameId) {
    return <Navigate to={`/host/lobby/${host.gameId}`} replace />;
  }

  const showFallbackBanner = (fellBack || exhausted || budgetPaused) && !bannerHidden;
  const fallbackMessage = budgetPaused
    ? narrator.pausedReason === "plus"
      ? t("tts.narratorPlusRequired")
      : narrator.pausedReason === "allowance"
        ? t("tts.narratorAllowanceSpent")
        : t("tts.narratorBudgetPaused")
    : exhausted
      ? t("tts.fallbackExhausted")
      : t("tts.fallbackSwitched", {
          engine: narrator.currentEngine ?? "",
          from: narrator.requestedEngine ?? "",
        });

  return (
    <>
      {showFallbackBanner && (
        <button
          type="button"
          onClick={() => setBannerHidden(true)}
          className="tv-t-md fixed top-3 left-1/2 z-40 -translate-x-1/2 rounded-xl border border-gold-500/50 bg-stage-raised px-5 py-3 font-semibold text-gold-400 shadow-overlay transition-colors hover:bg-stage-line"
        >
          {fallbackMessage}
        </button>
      )}
      <TVLayout
        grid={
          <CrosswordGrid
            puzzle={puzzle}
            playerCells={playerCells}
            selectedCell={selectedCell}
            highlightedCells={highlightedCells}
            onCellClick={selectCell}
            playerColorMap={playerColorMap}
            completedClues={completedClues}
            interactive={false}
          />
        }
        sidebar={
          <TVJoinCard
            code={multiplayer.shareCode}
            joinUrl={joinUrl}
            actions={
              <div className="flex shrink-0 flex-col items-stretch gap-2 self-start">
                {/* The finish dialog closed over a finished game: the way back to the standings and Next puzzle. */}
                {multiplayer.gameStatus === "completed" && !showCompletionModal && (
                  <button
                    type="button"
                    onClick={() => setCompletionModalDismissed(false)}
                    className={buttonClass("stage", "md", "tv-t-sm h-auto! py-2")}
                  >
                    <Trophy className="size-[1.3em]" aria-hidden />
                    {t('lobby.showResults')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCloseRoom}
                  className={buttonClass("stage", "md", "tv-t-sm h-auto! py-2")}
                >
                  <X className="size-[1.3em]" aria-hidden />
                  {t('lobby.closeRoom')}
                </button>
              </div>
            }
          />
        }
        scoreboard={
          <TVScoreboard
            players={multiplayerPlayers}
            totalCells={totalWhiteCells}
            isComplete={isComplete}
            clueCountsByPlayer={clueCountsByPlayer}
            totalClues={puzzle.clues.length}
          />
        }
        clues={
          <TVCluePanel
            clues={puzzle.clues}
            completedClues={completedClues}
            completedCluesByPlayer={completedCluesByPlayer}
            playerColorMap={playerColorMap}
          />
        }
        controls={
          <>
            <TTSMuteButton muted={tts.muted} toggleMute={tts.toggleMute} openSettings={tts.openSettings} />
            <TTSSettingsModal
              settingsOpen={tts.settingsOpen}
              closeSettings={tts.closeSettings}
              voices={tts.voices}
              voiceName={tts.voiceName}
              setVoiceName={tts.setVoiceName}
              rate={tts.rate}
              setRate={tts.setRate}
              pitch={tts.pitch}
              setPitch={tts.setPitch}
              speak={tts.speak}
              engine={tts.engine}
              setEngine={tts.setEngine}
              narratorEngine={tts.narratorEngine}
              setNarratorEngine={tts.setNarratorEngine}
              spokenEvents={tts.spokenEvents}
              setSpokenEvents={tts.setSpokenEvents}
              elevenLabsAvailable={tts.elevenLabsAvailable}
              elevenLabsVoiceId={tts.elevenLabsVoiceId}
              setElevenLabsVoiceId={tts.setElevenLabsVoiceId}
              elevenLabsVoices={tts.elevenLabsVoices}
            />
          </>
        }
      />
      <CompletionModal
        covered={replayOpen}
        open={showCompletionModal}
        totalCells={totalWhiteCells}
        totalClues={puzzle.clues.length}
        players={playerResults}
        onNextPuzzle={handleNewPuzzle}
        onBackToMenu={handleBackToMenu}
        onClose={() => setCompletionModalDismissed(true)}
        onWatchRoomReplay={
          roomReplay
            ? () => {
                track("room_replay_opened", { placement: "tv" });
                setReplayOpen(true);
              }
            : undefined
        }
        darkMode
      />
      <Presence>{replayOpen && roomReplay && puzzle && (
        <RoomReplayDialog puzzle={puzzle} replay={roomReplay} players={playerResults} playerColorMap={playerColorMap} darkMode onClose={() => setReplayOpen(false)} />
      )}</Presence>
    </>
  );
}
