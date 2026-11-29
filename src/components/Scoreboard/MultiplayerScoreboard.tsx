import { useTranslation } from "react-i18next";
import type { Player } from "../../types/game";
import { PlusName } from "../ui/PlusBadge";

interface MultiplayerScoreboardProps {
  players: Player[];
  totalCells: number;
  isComplete: boolean;
  clueCountsByPlayer?: Map<string, number>;
  totalClues?: number;
  /** A co-op room: everyone solved it together, so nobody is crowned. */
  coop?: boolean;
}

export function MultiplayerScoreboard({
  players,
  totalCells,
  isComplete,
  clueCountsByPlayer,
  totalClues,
  coop = false,
}: MultiplayerScoreboardProps) {
  const { t } = useTranslation();
  const totalScore = players.reduce((sum, p) => sum + p.score, 0);
  const totalPct = totalCells > 0 ? Math.round((totalScore / totalCells) * 100) : 0;
  const showClues = clueCountsByPlayer && totalClues != null && totalClues > 0;
  const totalCluesClaimed = showClues
    ? players.reduce((sum, p) => sum + (clueCountsByPlayer.get(p.userId) ?? 0), 0)
    : 0;

  const ranked = [...players].sort((a, b) => b.score - a.score);

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">
            {t('scoreboard.cells', { score: totalScore, total: totalCells })}
            {showClues && (
              <> · {t('scoreboard.clues', { score: totalCluesClaimed, total: totalClues })}</>
            )}
          </span>
          <span className="text-neutral-400">{totalPct}%</span>
        </div>
        <div className="h-2.5 rounded-full bg-neutral-200 overflow-hidden flex" role="progressbar" aria-label={t('scoreboard.cells', { score: totalScore, total: totalCells })} aria-valuenow={totalPct} aria-valuemin={0} aria-valuemax={100}>
          {players.map((player) => {
            const pct = totalCells > 0 ? (player.score / totalCells) * 100 : 0;
            return (
              <div
                key={player.userId}
                className="h-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: player.color,
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        {ranked.map((player, i) => {
          const pct = totalCells > 0 ? Math.round((player.score / totalCells) * 100) : 0;
          const playerClues = clueCountsByPlayer?.get(player.userId) ?? 0;
          return (
            <div key={player.userId} className="flex items-center gap-2.5">
              <div
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: player.color }}
              />
              <span className="text-sm font-medium text-neutral-700 flex-1 truncate">
                {isComplete && !coop && i === 0 && ranked[0].score > (ranked[1]?.score ?? 0) ? "🏆 " : ""}
                <PlusName userId={player.userId}>{player.displayName}</PlusName>
              </span>
              <span className="text-sm text-neutral-400 tabular-nums">
                {showClues
                  ? t('scoreboard.playerStats', { cells: player.score, clues: playerClues })
                  : `${player.score} (${pct}%)`}
              </span>
            </div>
          );
        })}
      </div>

      {isComplete && (
        <div className="text-center py-3 px-4 rounded-lg bg-green-50 border border-green-200">
          <p className="text-green-700 font-bold text-lg">{t('scoreboard.puzzleComplete')}</p>
          {coop && ranked.length > 1 && <p className="text-green-600 text-sm mt-1">{t('completion.coopSolved')}</p>}
          {!coop && ranked.length > 1 && ranked[0].score > ranked[1].score && (
            <p className="text-green-600 text-sm mt-1">
              {t('scoreboard.wins', { name: ranked[0].displayName })}
            </p>
          )}
          {!coop && ranked.length > 1 && ranked[0].score === ranked[1].score && (
            <p className="text-green-600 text-sm mt-1">{t('scoreboard.tie')}</p>
          )}
        </div>
      )}
    </div>
  );
}
