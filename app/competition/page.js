"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

export default function CompetitionPage() {
  const [competition, setCompetition] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [roundScores, setRoundScores] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const [openRound, setOpenRound] = useState(null);
  const [expandedGameRounds, setExpandedGameRounds] = useState({});
  const [roundDetails, setRoundDetails] = useState({});
  const [loadingRound, setLoadingRound] = useState(null);
  const [gameSummaryView, setGameSummaryView] = useState({});
  const [openSummaryRounds, setOpenSummaryRounds] = useState({});
  const [expandedGameSummaries, setExpandedGameSummaries] = useState({});
  const [liveRoundData, setLiveRoundData] = useState({});
  const [loadingLiveRound, setLoadingLiveRound] = useState(null);

  useEffect(() => {
    loadCompetition();
  }, []);

  // Keep the currently open round's provisional leaderboard up to date.
  useEffect(() => {
    const liveRound = [...rounds]
      .filter((round) => String(round.status).toLowerCase() === "open")
      .sort((a, b) => Number(b.round_number) - Number(a.round_number))[0];

    if (!liveRound) return;

    loadLiveRoundData(liveRound.id);
    const timer = setInterval(() => {
      loadLiveRoundData(liveRound.id);
    }, 30000);

    return () => clearInterval(timer);
  }, [rounds]);

  // --------------------------------------------------
  // GAME / ROUND DISPLAY
  // --------------------------------------------------

  function getGameNumber(roundNumber) {
    return Math.floor((Number(roundNumber) - 1) / 5) + 1;
  }

  function getGameRound(roundNumber) {
    return ((Number(roundNumber) - 1) % 5) + 1;
  }

  function getRoundLabel(roundNumber) {
    return `GAME ${getGameNumber(roundNumber)} • ROUND ${getGameRound(
      roundNumber
    )}`;
  }

  // --------------------------------------------------
  // LIVE LEADERBOARD FOR THE OPEN ROUND
  // Scores are calculated by a secure database RPC so RLS
  // does not limit the browser to the logged-in player's picks.
  // --------------------------------------------------

  async function loadLiveRoundData(roundId) {
    if (!roundId) return;

    try {
      setLoadingLiveRound(roundId);
      const { data, error } = await supabase().rpc(
        "get_live_pick7_round_leaderboard",
        { p_round_id: roundId }
      );

      if (error) throw error;

      const rows = data || [];
      const fixtureMap = new Map();
      const playerMap = new Map();

      rows.forEach((row) => {
        if (!fixtureMap.has(row.fixture_id)) {
          fixtureMap.set(row.fixture_id, {
            id: row.fixture_id,
            fixture_number: Number(row.fixture_number),
            home_team: row.home_team || "",
            away_team: row.away_team || "",
            home_score: row.home_score,
            away_score: row.away_score,
            result_entered: row.result_entered === true,
          });
        }

        if (!playerMap.has(row.player_id)) {
          playerMap.set(row.player_id, {
            player_id: row.player_id,
            name: row.display_name || "Player",
            fixturePoints: {},
            total: 0,
          });
        }

        const player = playerMap.get(row.player_id);
        const finished =
          row.result_entered === true &&
          row.home_score !== null &&
          row.home_score !== undefined &&
          row.away_score !== null &&
          row.away_score !== undefined;
        const points = finished ? Number(row.points || 0) : null;

        player.fixturePoints[Number(row.fixture_number)] = points;
        if (finished) player.total += points;
      });

      const fixtures = [...fixtureMap.values()].sort(
        (a, b) => a.fixture_number - b.fixture_number
      );
      const players = [...playerMap.values()].sort(
        (a, b) => b.total - a.total || a.name.localeCompare(b.name)
      );

      let previousTotal = null;
      let previousPosition = 0;
      const rankedPlayers = players.map((player, index) => {
        const position = player.total === previousTotal
          ? previousPosition
          : index + 1;
        previousTotal = player.total;
        previousPosition = position;
        return { ...player, position };
      });

      setLiveRoundData((current) => ({
        ...current,
        [roundId]: {
          fixtures,
          players: rankedPlayers,
          completedCount: fixtures.filter(
            (fixture) =>
              fixture.result_entered &&
              fixture.home_score !== null &&
              fixture.home_score !== undefined &&
              fixture.away_score !== null &&
              fixture.away_score !== undefined
          ).length,
        },
      }));
    } catch (error) {
      console.error("Live round leaderboard error:", error);
    } finally {
      setLoadingLiveRound(null);
    }
  }

  // --------------------------------------------------
  // LOAD COMPETITION
  // --------------------------------------------------

  async function loadCompetition() {
    try {
      setLoading(true);
      setMessage("");

      const db = supabase();

      // --------------------------------------------------
      // COMPETITION
      // --------------------------------------------------

      const {
        data: competitionData,
        error: competitionError,
      } = await db
        .from("competitions")
        .select(
          "id, name, rounds_total, current_round, status"
        )
        .order("created_at", {
          ascending: false,
        })
        .limit(1)
        .maybeSingle();

      if (competitionError) {
        throw competitionError;
      }

      if (!competitionData) {
        setCompetition(null);
        setRounds([]);
        setRoundScores([]);
        return;
      }

      setCompetition(competitionData);

      // --------------------------------------------------
      // ROUNDS
      // --------------------------------------------------

      const {
        data: roundData,
        error: roundError,
      } = await db
        .from("rounds")
        .select("id, round_number, status")
        .eq(
          "competition_id",
          competitionData.id
        )
        .order("round_number", {
          ascending: true,
        });

      if (roundError) {
        throw roundError;
      }

      const roundList = roundData || [];

      setRounds(roundList);

      if (roundList.length === 0) {
        setRoundScores([]);
        return;
      }

      const roundIds = roundList.map(
        (round) => round.id
      );

      // --------------------------------------------------
      // ROUND SCORES
      // --------------------------------------------------

      const {
        data: scoreData,
        error: scoreError,
      } = await db
        .from("round_scores")
        .select(
          "round_id, player_id, match_points, competition_points, position, entered"
        )
        .in("round_id", roundIds);

      if (scoreError) {
        throw scoreError;
      }

      setRoundScores(scoreData || []);

      // --------------------------------------------------
      // PLAYER NAMES
      // --------------------------------------------------

      const playerIds = [
        ...new Set(
          (scoreData || []).map(
            (score) => score.player_id
          )
        ),
      ];

      if (playerIds.length > 0) {
        const {
          data: profileData,
          error: profileError,
        } = await db
          .from("profiles")
          .select("id, display_name")
          .in("id", playerIds);

        if (profileError) {
          throw profileError;
        }

        const profileMap = {};

        (profileData || []).forEach(
          (profile) => {
            profileMap[profile.id] =
              profile.display_name ||
              "Player";
          }
        );

        setProfiles(profileMap);
      }
    } catch (error) {
      console.error(
        "Competition loading error:",
        error
      );

      setMessage(
        error?.message ||
          "Unable to load the competition."
      );
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------------------------
  // LOAD COMPLETED ROUND
  // --------------------------------------------------

  async function loadRoundDetails(roundId) {
    if (roundDetails[roundId]) {
      return;
    }

    setLoadingRound(roundId);

    try {
      const {
        data,
        error,
      } = await supabase().rpc(
        "get_completed_pick7_round_details",
        {
          p_round_id: roundId,
        }
      );

      if (error) {
        throw error;
      }

      const rows = data || [];

      const fixtureIds = [
        ...new Set(
          rows
            .map(
              (row) => row.fixture_id
            )
            .filter(Boolean)
        ),
      ];

      let fixtures = [];

      if (fixtureIds.length > 0) {
        const {
          data: fixtureData,
          error: fixtureError,
        } = await supabase()
          .from("fixtures")
          .select(
            "id, home_team, away_team"
          )
          .in("id", fixtureIds);

        if (fixtureError) {
          throw fixtureError;
        }

        fixtures = fixtureData || [];
      }

      const fixtureMap =
        Object.fromEntries(
          fixtures.map((fixture) => [
            fixture.id,
            fixture,
          ])
        );

      const enrichedRows =
        rows.map((row) => ({
          ...row,

          home_team:
            fixtureMap[row.fixture_id]
              ?.home_team || "",

          away_team:
            fixtureMap[row.fixture_id]
              ?.away_team || "",
        }));

      setRoundDetails(
        (current) => ({
          ...current,
          [roundId]:
            enrichedRows,
        })
      );
    } catch (error) {
      console.error(
        "Round details error:",
        error
      );

      setMessage(
        "Unable to load round results: " +
          (error?.message ||
            "Unknown error")
      );
    } finally {
      setLoadingRound(null);
    }
  }

  // --------------------------------------------------
  // OPEN / CLOSE ROUND
  // --------------------------------------------------

  async function toggleRound(round) {
    const completed =
      String(round.status).toLowerCase() ===
      "completed";

    if (!completed) {
      return;
    }

    if (openRound === round.id) {
      setOpenRound(null);
      return;
    }

    setOpenRound(round.id);

    await loadRoundDetails(
      round.id
    );
  }

  // --------------------------------------------------
  // GET SCORES FOR ROUND
  // --------------------------------------------------

  function getScoresForRound(roundId) {
    return roundScores.filter(
      (score) =>
        score.round_id === roundId
    );
  }

  // --------------------------------------------------
  // BUILD PLAYER RESULTS
  // --------------------------------------------------

  function buildPlayerResults(
    details,
    roundId
  ) {
    const players = {};

    details.forEach((row) => {
      if (!players[row.player_id]) {
        players[row.player_id] = {
          player_id:
            row.player_id,

          name:
            row.display_name ||
            profiles[
              row.player_id
            ] ||
            "Player",

          games: {},

          total: 0,
        };
      }

      const points = Number(
        row.points || 0
      );

      players[
        row.player_id
      ].games[
        row.fixture_number
      ] = {
        points,

        prediction:
          `${row.predicted_home} - ${row.predicted_away}`,

        actual:
          `${row.actual_home} - ${row.actual_away}`,

        home_team:
          row.home_team,

        away_team:
          row.away_team,
      };

      players[
        row.player_id
      ].total += points;
    });

    const scores =
      getScoresForRound(
        roundId
      );

    Object.values(players).forEach(
      (player) => {
        const score =
          scores.find(
            (item) =>
              item.player_id ===
              player.player_id
          );

        // Show cumulative competition points for this game up to
        // and including the round being viewed. Keep the round's
        // own position unchanged.
        const currentRound = rounds.find(
          (round) => round.id === roundId
        );
        const currentRoundNumber = Number(
          currentRound?.round_number || 0
        );
        const currentGameNumber = currentRoundNumber > 0
          ? getGameNumber(currentRoundNumber)
          : 1;
        const eligibleRoundIds = new Set(
          rounds
            .filter((round) => {
              const number = Number(round.round_number || 0);
              return number > 0 &&
                getGameNumber(number) === currentGameNumber &&
                number <= currentRoundNumber;
            })
            .map((round) => round.id)
        );
        player.competitionPoints = roundScores
          .filter((item) =>
            item.player_id === player.player_id &&
            eligibleRoundIds.has(item.round_id)
          )
          .reduce(
            (sum, item) => sum + Number(item.competition_points || 0),
            0
          );

        player.position = score ? score.position : "-";
      }
    );

    return Object.values(
      players
    ).sort(
      (a, b) => {
        // Order result cards by the actual finishing position for this
        // round, not by cumulative competition points.
        const positionA = Number(a.position);
        const positionB = Number(b.position);
        const hasPositionA = Number.isFinite(positionA);
        const hasPositionB = Number.isFinite(positionB);

        if (hasPositionA && hasPositionB && positionA !== positionB) {
          return positionA - positionB;
        }
        if (hasPositionA !== hasPositionB) {
          return hasPositionA ? -1 : 1;
        }

        // Keep ties together; use match points and name only as stable
        // ordering within the same round position.
        return (
          b.total - a.total ||
          a.name.localeCompare(b.name)
        );
      }
    );
  }

  // --------------------------------------------------
  // GET FIXTURES
  // --------------------------------------------------

  function getFixtures(details) {
    const fixtures = {};

    details.forEach((row) => {
      if (
        !fixtures[
          row.fixture_number
        ]
      ) {
        fixtures[
          row.fixture_number
        ] = {
          fixture_number:
            row.fixture_number,

          fixture_id:
            row.fixture_id,

          actual_home:
            row.actual_home,

          actual_away:
            row.actual_away,

          home_team:
            row.home_team,

          away_team:
            row.away_team,
        };
      }
    });

    return Object.values(
      fixtures
    ).sort(
      (a, b) =>
        a.fixture_number -
        b.fixture_number
    );
  }

  // --------------------------------------------------
  // COMPETITION LEADERBOARD
  // --------------------------------------------------

  function buildLeaderboard() {
    const playerMap = {};
    const roundById = Object.fromEntries(
      rounds.map((round) => [round.id, round])
    );
    const latestRoundNumber = rounds.reduce(
      (latest, round) => Math.max(latest, Number(round.round_number) || 0),
      0
    );
    const currentGameNumber = latestRoundNumber > 0
      ? getGameNumber(latestRoundNumber)
      : 1;

    // Keep the current game's leaderboard limited to players who
    // have a score in the current game, but load their earlier game
    // round scores too so the historical Game 1 and Game 2 boxes
    // display correctly. Historical points must not affect this
    // game's total.
    const currentGamePlayerIds = new Set(
      roundScores
        .filter((score) => {
          const scoreRound = roundById[score.round_id];
          return scoreRound &&
            getGameNumber(scoreRound.round_number) === currentGameNumber;
        })
        .map((score) => score.player_id)
    );

    roundScores.forEach(
      (score) => {
        const scoreRound = roundById[score.round_id];
        if (!scoreRound || !currentGamePlayerIds.has(score.player_id)) {
          return;
        }

        if (
          !playerMap[
            score.player_id
          ]
        ) {
          playerMap[
            score.player_id
          ] = {
            player_id:
              score.player_id,

            name:
              profiles[
                score.player_id
              ] ||
              "Player",

            total: 0,

            rounds: {},
          };
        }

        const points =
          Number(
            score.competition_points ||
              0
          );

        // Store every available round score for the display boxes.
        playerMap[
          score.player_id
        ].rounds[
          score.round_id
        ] = points;

        // Only current-game rounds contribute to the headline total.
        if (
          getGameNumber(scoreRound.round_number) === currentGameNumber
        ) {
          playerMap[
            score.player_id
          ].total += points;
        }
      }
    );

    const players =
      Object.values(
        playerMap
      ).sort(
        (a, b) =>
          b.total - a.total ||
          a.name.localeCompare(
            b.name
          )
      );

    let previousTotal =
      null;

    let previousPosition = 0;

    return players.map(
      (player, index) => {
        let position;

        if (
          previousTotal !==
            null &&
          player.total ===
            previousTotal
        ) {
          position =
            previousPosition;
        } else {
          position =
            index + 1;
        }

        previousTotal =
          player.total;

        previousPosition =
          position;

        return {
          ...player,
          position,
        };
      }
    );
  }

  // --------------------------------------------------
  // POSITION STYLE
  // --------------------------------------------------

  function getPositionStyle(
    position
  ) {
    if (position === 1) {
      return {
        border:
          "2px solid #f5c842",

        background:
          "linear-gradient(90deg, rgba(245,200,66,0.16), rgba(255,255,255,0.04))",

        badgeBackground:
          "#f5c842",

        badgeColor: "#111",
      };
    }

    if (position === 2) {
      return {
        border:
          "2px solid #c9d2dc",

        background:
          "linear-gradient(90deg, rgba(201,210,220,0.14), rgba(255,255,255,0.04))",

        badgeBackground:
          "#e6ebf0",

        badgeColor: "#222",
      };
    }

    if (position === 3) {
      return {
        border:
          "2px solid #e59443",

        background:
          "linear-gradient(90deg, rgba(229,148,67,0.14), rgba(255,255,255,0.04))",

        badgeBackground:
          "#e59443",

        badgeColor: "#111",
      };
    }

    return {
      border:
        "2px solid rgba(0,140,210,0.75)",

      background:
        "rgba(255,255,255,0.025)",

      badgeBackground:
        "rgba(0,90,140,0.35)",

      badgeColor: "#fff",
    };
  }

  // --------------------------------------------------
  // ROUND SCORE BOX
  // --------------------------------------------------

  function RoundScoreBox({
    round,
    player,
  }) {
    const value =
      player.rounds[
        round.id
      ];

    return (
      <div
        style={{
          minWidth: 0,

          textAlign: "center",

          padding: "7px 3px",

          borderRadius: "10px",

          border:
            "2px solid rgba(0,140,210,0.8)",

          background:
            "rgba(0,70,110,0.18)",
        }}
      >
        <div
          style={{
            fontSize: "10px",

            fontWeight: "700",

            opacity: 0.75,

            marginBottom: "3px",
          }}
        >
          R
          {getGameRound(
            round.round_number
          )}
        </div>

        <strong
          style={{
            fontSize: "15px",

            whiteSpace:
              "nowrap",
          }}
        >
          {value ?? "–"}
        </strong>
      </div>
    );
  }

  // --------------------------------------------------
  // LEADERBOARD PLAYER CARD
  // --------------------------------------------------

  function LeaderboardPlayer({
    player,
  }) {
    const style =
      getPositionStyle(
        player.position
      );

    const game1Rounds =
      rounds.filter(
        (round) =>
          getGameNumber(
            round.round_number
          ) === 1
      );

    const game2Rounds =
      rounds.filter(
        (round) =>
          getGameNumber(
            round.round_number
          ) === 2
      );

    return (
      <div
        style={{
          borderRadius:
            "14px",

          border:
            style.border,

          background:
            style.background,

          padding: "10px",

          boxSizing:
            "border-box",
        }}
      >
        {/* PLAYER HEADER */}

        <div
          style={{
            display: "flex",

            alignItems:
              "center",

            gap: "10px",

            marginBottom:
              "10px",
          }}
        >
          {/* POSITION */}

          <div
            style={{
              width: "42px",

              height: "42px",

              minWidth: "42px",

              borderRadius:
                "50%",

              background:
                style.badgeBackground,

              color:
                style.badgeColor,

              display: "flex",

              alignItems:
                "center",

              justifyContent:
                "center",

              fontSize: "17px",

              fontWeight:
                "800",
            }}
          >
            {player.position}
          </div>

          {/* NAME */}

          <div
            style={{
              flex: 1,

              minWidth: 0,
            }}
          >
            <strong
              style={{
                fontSize:
                  "17px",

                display:
                  "block",

                overflow:
                  "hidden",

                textOverflow:
                  "ellipsis",

                whiteSpace:
                  "nowrap",
              }}
            >
              {player.name}
            </strong>
          </div>

          {/* CURRENT GAME TOTAL */}

          <div
            style={{
              textAlign:
                "right",

              minWidth:
                "55px",
            }}
          >
            <div
              style={{
                fontSize:
                  "10px",

                opacity:
                  0.7,

                fontWeight:
                  "700",
              }}
            >
              GAME {getGameNumber(Math.max(...rounds.map((round) => Number(round.round_number) || 0), 1))} TOTAL
            </div>

            <strong
              style={{
                fontSize:
                  "19px",
              }}
            >
              {player.total}
            </strong>
          </div>
        </div>

        {/* GAME 1 */}

        {game1Rounds.length >
          0 && (
          <div
            style={{
              marginBottom:
                game2Rounds.length >
                0
                  ? "10px"
                  : "0",
            }}
          >
            <div
              style={{
                fontSize:
                  "10px",

                fontWeight:
                  "800",

                letterSpacing:
                  "0.5px",

                marginBottom:
                  "5px",

                opacity:
                  0.7,
              }}
            >
              GAME 1
            </div>

            <div
              style={{
                display:
                  "grid",

                gridTemplateColumns:
                  "repeat(5, minmax(0, 1fr))",

                gap: "5px",
              }}
            >
              {game1Rounds.map(
                (round) => (
                  <RoundScoreBox
                    key={
                      round.id
                    }
                    round={
                      round
                    }
                    player={
                      player
                    }
                  />
                )
              )}
            </div>
          </div>
        )}

        {/* GAME 2 */}

        {game2Rounds.length >
          0 && (
          <div>
            <div
              style={{
                fontSize:
                  "10px",

                fontWeight:
                  "800",

                letterSpacing:
                  "0.5px",

                marginBottom:
                  "5px",

                opacity:
                  0.7,
              }}
            >
              GAME 2
            </div>

            <div
              style={{
                display:
                  "grid",

                gridTemplateColumns:
                  "repeat(5, minmax(0, 1fr))",

                gap: "5px",
              }}
            >
              {game2Rounds.map(
                (round) => (
                  <RoundScoreBox
                    key={
                      round.id
                    }
                    round={
                      round
                    }
                    player={
                      player
                    }
                  />
                )
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --------------------------------------------------
  // LOADING
  // --------------------------------------------------

  if (loading) {
    return (
      <main className="wrap">
        <div className="card">
          <div className="muted">
            5 ROUND COMPETITION
          </div>

          <h2>
            5 Rounds
          </h2>

          <p className="muted">
            Loading competition...
          </p>
        </div>
      </main>
    );
  }

  // --------------------------------------------------
  // ERROR
  // --------------------------------------------------

  if (message) {
    return (
      <main className="wrap">
        <div className="card">
          <div className="muted">
            5 ROUND COMPETITION
          </div>

          <h2>
            5 Rounds
          </h2>

          <div className="notice">
            {message}
          </div>
        </div>
      </main>
    );
  }

  // --------------------------------------------------
  // NO COMPETITION
  // --------------------------------------------------

  if (!competition) {
    return (
      <main className="wrap">
        <div className="card">
          <div className="muted">
            5 ROUND COMPETITION
          </div>

          <h2>
            5 Rounds
          </h2>

          <p className="muted">
            No competition has
            been created yet.
          </p>
        </div>
      </main>
    );
  }

  const leaderboard =
    buildLeaderboard();

  // Build a separate summary for every five-round game represented in the rounds.
  const gameNumbers = [...new Set(
    rounds.map((round) => getGameNumber(round.round_number))
  )].sort((a, b) => a - b);
  const currentGameNumber = rounds.length
    ? getGameNumber(Math.max(...rounds.map((round) => Number(round.round_number) || 0)))
    : 1;

  const gameSummaries = gameNumbers.map((gameNumber) => {
    const gameRounds = rounds.filter(
      (round) => getGameNumber(round.round_number) === gameNumber
    );
    const completedGameRounds = gameRounds.filter(
      (round) => String(round.status).toLowerCase() === "completed"
    );

    const roundResults = completedGameRounds.map((round) => {
      const scores = roundScores
        .filter((score) => score.round_id === round.id)
        .map((score) => ({
          id: score.player_id,
          name: profiles[score.player_id] || "Player",
          points: Number(score.competition_points || 0),
        }))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));

      let previousPoints = null;
      let previousPosition = 0;
      const players = scores.map((player, index) => {
        const position = previousPoints === player.points
          ? previousPosition
          : index + 1;
        previousPoints = player.points;
        previousPosition = position;
        return { ...player, position };
      });

      return { round, players };
    });

    const gameTotals = {};
    completedGameRounds.forEach((round) => {
      roundScores
        .filter((score) => score.round_id === round.id)
        .forEach((score) => {
          if (!gameTotals[score.player_id]) {
            gameTotals[score.player_id] = {
              id: score.player_id,
              name: profiles[score.player_id] || "Player",
              points: 0,
            };
          }
          gameTotals[score.player_id].points += Number(score.competition_points || 0);
        });
    });

    const standings = Object.values(gameTotals).sort(
      (a, b) => b.points - a.points || a.name.localeCompare(b.name)
    );
    const isComplete = gameRounds.length >= 5 && completedGameRounds.length >= 5;
    const highest = standings.length ? standings[0].points : 0;
    const winners = isComplete
      ? standings.filter((player) => player.points === highest && highest > 0)
      : [];

    const activeView = gameSummaryView[gameNumber] || (isComplete ? "overall" : "round");

    return {
      gameNumber,
      roundResults,
      standings,
      isComplete,
      winners,
      activeView,
    };
  });

  // --------------------------------------------------
  // MAIN PAGE
  // --------------------------------------------------

  return (
    <main className="wrap">

      {/* HEADER */}

      <div className="card">
        <div className="muted">
          5 ROUND COMPETITION
        </div>

        <h2>
          {competition.name ||
            "Pick 7 Competition"}
        </h2>

        <p className="muted">
          Five rounds of Pick 7.
          <br />
          <br />
          Completed rounds show
          everyone's results,
          predictions and points.
        </p>
      </div>

      {/* COMPETITION ROUNDS */}

      <div className="card">
        <h3>
          Competition Rounds
        </h3>

        {gameNumbers.map(
          (gameNumber) => {
            const gameRounds =
              rounds.filter(
                (round) =>
                  getGameNumber(
                    round.round_number
                  ) ===
                  gameNumber
              );

            if (
              gameRounds.length ===
              0
            ) {
              return null;
            }

            return (
              <div
                key={
                  gameNumber
                }
                style={{
                  marginTop:
                    gameNumber ===
                    1
                      ? "12px"
                      : "24px",
                }}
              >

                {/* COLLAPSIBLE GAME HEADING */}
                <button
                  type="button"
                  onClick={() => setExpandedGameRounds((current) => ({
                    ...current,
                    [gameNumber]: !(current[gameNumber] ?? (gameNumber === currentGameNumber)),
                  }))}
                  aria-expanded={expandedGameRounds[gameNumber] ?? (gameNumber === currentGameNumber)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    marginBottom: (expandedGameRounds[gameNumber] ?? (gameNumber === currentGameNumber)) ? "10px" : "0",
                    padding: "12px 14px",
                    borderRadius: "12px",
                    border: "1px solid rgba(0,140,210,0.35)",
                    background: "rgba(255,255,255,0.045)",
                    color: "inherit",
                    font: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <span style={{ fontSize: "20px" }}>{gameNumber === 1 ? "🏆" : "🎯"}</span>
                    <strong style={{ fontSize: "18px", letterSpacing: "0.3px" }}>GAME {gameNumber}</strong>
                    {gameNumber === currentGameNumber && (
                      <span className="muted" style={{ fontSize: "11px", marginLeft: "4px", fontWeight: "600" }}>
                        CURRENT GAME
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" style={{ fontSize: "18px", flexShrink: 0 }}>
                    {(expandedGameRounds[gameNumber] ?? (gameNumber === currentGameNumber)) ? "▲" : "▼"}
                  </span>
                </button>

                {/* ROUNDS FOR THIS GAME */}

                {(expandedGameRounds[gameNumber] ?? (gameNumber === currentGameNumber)) && (
                <div
                  style={{
                    display:
                      "flex",

                    flexDirection:
                      "column",

                    gap: "10px",
                  }}
                >
                  {gameRounds.map(
                    (round) => {
                      const completed =
                        String(
                          round.status
                        ).toLowerCase() ===
                        "completed";

                      const isOpen =
                        openRound ===
                        round.id;

                      const details =
                        roundDetails[
                          round.id
                        ] || [];

                      const playerResults =
                        buildPlayerResults(
                          details,
                          round.id
                        );

                      const fixtures =
                        getFixtures(
                          details
                        );

                      return (
                        <div
                          key={
                            round.id
                          }
                          style={{
                            borderRadius:
                              "12px",

                            background:
                              gameNumber ===
                                currentGameNumber &&
                              !completed
                                ? "rgba(0,140,210,0.10)"
                                : "rgba(255,255,255,0.05)",

                            border:
                              gameNumber ===
                                currentGameNumber &&
                              !completed
                                ? "1px solid rgba(0,140,210,0.45)"
                                : "1px solid rgba(255,255,255,0.08)",

                            overflow:
                              "hidden",
                          }}
                        >

                          {/* ROUND BUTTON */}

                          <button
                            type="button"
                            onClick={() =>
                              toggleRound(
                                round
                              )
                            }
                            disabled={
                              !completed
                            }
                            style={{
                              width:
                                "100%",

                              display:
                                "flex",

                              justifyContent:
                                "space-between",

                              alignItems:
                                "center",

                              padding:
                                "16px",

                              border:
                                "none",

                              background:
                                "transparent",

                              color:
                                "inherit",

                              cursor:
                                completed
                                  ? "pointer"
                                  : "default",

                              fontSize:
                                "16px",

                              textAlign:
                                "left",
                            }}
                          >
                            <strong>
                              {getRoundLabel(
                                round.round_number
                              )}
                            </strong>

                            <span
                              style={{
                                display:
                                  "flex",

                                alignItems:
                                  "center",

                                gap:
                                  "10px",

                                whiteSpace:
                                  "nowrap",
                              }}
                            >
                              <span
                                className={
                                  completed
                                    ? "muted"
                                    : ""
                                }
                                style={{
                                  fontWeight:
                                    completed
                                      ? "400"
                                      : "700",
                                }}
                              >
                                {String(
                                  round.status ||
                                    "NOT STARTED"
                                ).toUpperCase()}
                              </span>

                              {completed && (
                                <span>
                                  {isOpen
                                    ? "▲"
                                    : "▼"}
                                </span>
                              )}
                            </span>
                          </button>

                          {/* LIVE TABLE FOR THE CURRENT OPEN ROUND */}
                          {!completed && (
                            <div style={{ padding: "0 12px 14px 12px", borderTop: "1px solid rgba(0,140,210,0.25)" }}>
                              {(() => {
                                const live = liveRoundData[round.id];
                                return (
                                  <>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", margin: "12px 0 8px" }}>
                                      <strong style={{ fontSize: "13px" }}>⚡ LIVE ROUND LEADERBOARD</strong>
                                      <span className="muted" style={{ fontSize: "11px", whiteSpace: "nowrap" }}>
                                        {live ? `${live.completedCount} OF 7 SCORED` : "LOADING"}
                                      </span>
                                    </div>
                                    <p className="muted" style={{ fontSize: "12px", margin: "0 0 10px" }}>
                                      Points from completed matches only. Exact score = 10 points; correct result = 6 points. Updates every 30 seconds.
                                    </p>
                                    {!live ? (
                                      <p className="muted" style={{ margin: "8px 0" }}>
                                        {loadingLiveRound === round.id ? "Loading live scores..." : "Live scores will appear shortly."}
                                      </p>
                                    ) : (
                                      <>
                                        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "4px", marginBottom: "10px" }}>
                                          {Array.from({ length: 7 }, (_, index) => {
                                            const fixture = live.fixtures.find((item) => item.fixture_number === index + 1);
                                            const finished = fixture && fixture.result_entered === true &&
                                              fixture.home_score !== null && fixture.home_score !== undefined &&
                                              fixture.away_score !== null && fixture.away_score !== undefined;
                                            return (
                                              <div key={index + 1} style={{ minWidth: 0, padding: "6px 2px", borderRadius: "7px", textAlign: "center", background: finished ? "rgba(0,140,90,0.13)" : "rgba(255,255,255,0.04)" }}>
                                                <div className="muted" style={{ fontSize: "10px" }}>M{index + 1}</div>
                                                <strong style={{ display: "block", fontSize: "11px" }}>
                                                  {finished ? `${fixture.home_score}-${fixture.away_score}` : "—"}
                                                </strong>
                                              </div>
                                            );
                                          })}
                                        </div>
                                        <div style={{ width: "100%", minWidth: 0, overflow: "hidden" }}>
                                          <div style={{ display: "grid", gridTemplateColumns: "18px minmax(0, 1fr) repeat(7, minmax(0, 19px)) 38px", alignItems: "center", columnGap: "2px", padding: "0 4px 7px", boxSizing: "border-box", width: "100%" }}>
                                            <span className="muted" style={{ fontSize: "9px", textAlign: "center" }}>#</span>
                                            <span className="muted" style={{ fontSize: "9px", letterSpacing: "0.3px" }}>PLAYER</span>
                                            {Array.from({ length: 7 }, (_, index) => (
                                              <span key={index + 1} className="muted" style={{ fontSize: "9px", textAlign: "center" }}>M{index + 1}</span>
                                            ))}
                                            <strong style={{ fontSize: "9px", textAlign: "center", color: "#f5c842" }}>TOTAL</strong>
                                          </div>

                                          <div style={{ display: "flex", flexDirection: "column", gap: "5px", width: "100%" }}>
                                            {live.players.map((player) => (
                                              <div key={player.player_id} style={{ display: "grid", gridTemplateColumns: "18px minmax(0, 1fr) repeat(7, minmax(0, 19px)) 38px", alignItems: "center", columnGap: "2px", padding: "7px 4px", borderRadius: "9px", boxSizing: "border-box", width: "100%", minWidth: 0, background: player.position === 1 ? "rgba(245,200,66,0.10)" : "rgba(255,255,255,0.035)", border: player.position === 1 ? "1px solid rgba(245,200,66,0.55)" : "1px solid rgba(255,255,255,0.07)" }}>
                                                <strong style={{ fontSize: "10px", textAlign: "center", color: player.position === 1 ? "#f5c842" : "rgba(255,255,255,0.78)" }}>{player.position}</strong>
                                                <strong style={{ fontSize: "10px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{player.name}</strong>
                                                {Array.from({ length: 7 }, (_, index) => {
                                                  const value = player.fixturePoints[index + 1];
                                                  const pending = value === null || value === undefined;
                                                  return (
                                                    <span key={index + 1} style={{ textAlign: "center", fontSize: "10px", fontWeight: value > 0 ? 700 : 500, color: pending ? "rgba(255,255,255,0.32)" : value > 0 ? "#ffffff" : "rgba(255,255,255,0.72)" }}>
                                                      {pending ? "–" : value}
                                                    </span>
                                                  );
                                                })}
                                                <strong style={{ textAlign: "center", fontSize: "11px", color: "#f5c842", background: "rgba(245,200,66,0.12)", borderRadius: "6px", padding: "4px 1px", minWidth: 0 }}>{player.total}</strong>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      </>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          )}

                          {/* OPEN COMPLETED ROUND */}

                          {isOpen && (
                            <div
                              style={{
                                padding:
                                  "0 12px 16px 12px",

                                borderTop:
                                  "1px solid rgba(255,255,255,0.08)",
                              }}
                            >

                              {loadingRound ===
                                round.id && (
                                <div
                                  style={{
                                    padding:
                                      "20px 0",

                                    textAlign:
                                      "center",
                                  }}
                                >
                                  <p className="muted">
                                    Loading{" "}
                                    {getRoundLabel(
                                      round.round_number
                                    )}{" "}
                                    results...
                                  </p>
                                </div>
                              )}

                              {loadingRound !==
                                round.id &&
                                details.length ===
                                  0 && (
                                  <div
                                    style={{
                                      padding:
                                        "20px 0",
                                    }}
                                  >
                                    <p className="muted">
                                      No completed
                                      results are
                                      available yet.
                                    </p>
                                  </div>
                                )}

                              {loadingRound !==
                                round.id &&
                                details.length >
                                  0 && (
                                  <>
                                    {/* ACTUAL RESULTS */}

                                    <div
                                      style={{
                                        marginTop:
                                          "14px",

                                        marginBottom:
                                          "20px",
                                      }}
                                    >
                                      <div
                                        className="muted"
                                        style={{
                                          marginBottom:
                                            "10px",
                                        }}
                                      >
                                        ACTUAL
                                        RESULTS
                                      </div>

                                      <div
                                        style={{
                                          display:
                                            "grid",

                                          gridTemplateColumns:
                                            "repeat(2, minmax(0, 1fr))",

                                          gap: "8px",
                                        }}
                                      >
                                        {fixtures.map(
                                          (
                                            fixture
                                          ) => (
                                            <div
                                              key={
                                                fixture.fixture_number
                                              }
                                              style={{
                                                padding:
                                                  "10px 6px",

                                                borderRadius:
                                                  "10px",

                                                background:
                                                  "rgba(255,255,255,0.04)",

                                                textAlign:
                                                  "center",
                                              }}
                                            >
                                              <div
                                                className="muted"
                                                style={{
                                                  fontSize:
                                                    "11px",

                                                  marginBottom:
                                                    "4px",
                                                }}
                                              >
                                                G
                                                {
                                                  fixture.fixture_number
                                                }
                                              </div>

                                              <div
                                                style={{
                                                  fontSize:
                                                    "12px",

                                                  lineHeight:
                                                    "1.3",
                                                }}
                                              >
                                                {
                                                  fixture.home_team
                                                }
                                                <br />

                                                <span className="muted">
                                                  v
                                                </span>

                                                <br />

                                                {
                                                  fixture.away_team
                                                }
                                              </div>

                                              <strong
                                                style={{
                                                  display:
                                                    "block",

                                                  marginTop:
                                                    "6px",

                                                  fontSize:
                                                    "16px",
                                                }}
                                              >
                                                {
                                                  fixture.actual_home
                                                }{" "}
                                                -{" "}
                                                {
                                                  fixture.actual_away
                                                }
                                              </strong>
                                            </div>
                                          )
                                        )}
                                      </div>
                                    </div>

                                    {/* PLAYER RESULTS */}

                                    <div>
                                      <div
                                        className="muted"
                                        style={{
                                          marginBottom:
                                            "10px",
                                        }}
                                      >
                                        PLAYER
                                        RESULTS
                                      </div>

                                      <div
                                        style={{
                                          display:
                                            "flex",

                                          flexDirection:
                                            "column",

                                          gap:
                                            "10px",
                                        }}
                                      >
                                        {playerResults.map(
                                          (
                                            player
                                          ) => (
                                            <div
                                              key={
                                                player.player_id
                                              }
                                              style={{
                                                padding:
                                                  "12px",

                                                borderRadius:
                                                  "12px",

                                                background:
                                                  "rgba(255,255,255,0.04)",

                                                border:
                                                  "1px solid rgba(255,255,255,0.06)",
                                              }}
                                            >

                                              {/* PLAYER NAME */}

                                              <div
                                                style={{
                                                  display:
                                                    "flex",

                                                  justifyContent:
                                                    "space-between",

                                                  alignItems:
                                                    "center",

                                                  gap:
                                                    "8px",

                                                  marginBottom:
                                                    "10px",
                                                }}
                                              >
                                                <strong
                                                  style={{
                                                    fontSize:
                                                      "15px",
                                                  }}
                                                >
                                                  {
                                                    player.name
                                                  }
                                                </strong>

                                                <strong>
                                                  {
                                                    player.total
                                                  }{" "}
                                                  MATCH
                                                  POINTS
                                                </strong>
                                              </div>

                                              {/* 7 GAMES */}

                                              <div
                                                style={{
                                                  display:
                                                    "grid",

                                                  gridTemplateColumns:
                                                    "repeat(7, minmax(0, 1fr))",

                                                  gap:
                                                    "4px",
                                                }}
                                              >
                                                {[
                                                  1,
                                                  2,
                                                  3,
                                                  4,
                                                  5,
                                                  6,
                                                  7,
                                                ].map(
                                                  (
                                                    number
                                                  ) => {
                                                    const game =
                                                      player
                                                        .games[
                                                        number
                                                      ];

                                                    return (
                                                      <div
                                                        key={
                                                          number
                                                        }
                                                        style={{
                                                          textAlign:
                                                            "center",

                                                          padding:
                                                            "7px 2px",

                                                          borderRadius:
                                                            "7px",

                                                          background:
                                                            "rgba(255,255,255,0.05)",
                                                        }}
                                                      >
                                                        <div
                                                          className="muted"
                                                          style={{
                                                            fontSize:
                                                              "10px",
                                                          }}
                                                        >
                                                          G
                                                          {
                                                            number
                                                          }
                                                        </div>

                                                        <strong
                                                          style={{
                                                            fontSize:
                                                              "14px",
                                                          }}
                                                        >
                                                          {game
                                                            ? game.points
                                                            : "-"}
                                                        </strong>
                                                      </div>
                                                    );
                                                  }
                                                )}
                                              </div>

                                              {/* ROUND POSITION / COMPETITION POINTS */}

                                              <div
                                                style={{
                                                  display:
                                                    "grid",

                                                  gridTemplateColumns:
                                                    "1fr 1fr",

                                                  gap:
                                                    "8px",

                                                  marginTop:
                                                    "10px",
                                                }}
                                              >
                                                <div
                                                  style={{
                                                    padding:
                                                      "8px",

                                                    borderRadius:
                                                      "8px",

                                                    background:
                                                      "rgba(255,255,255,0.04)",

                                                    textAlign:
                                                      "center",
                                                  }}
                                                >
                                                  <div
                                                    className="muted"
                                                    style={{
                                                      fontSize:
                                                        "10px",
                                                    }}
                                                  >
                                                    ROUND
                                                    POSITION
                                                  </div>

                                                  <strong>
                                                    {
                                                      player.position
                                                    }
                                                  </strong>
                                                </div>

                                                <div
                                                  style={{
                                                    padding:
                                                      "8px",

                                                    borderRadius:
                                                      "8px",

                                                    background:
                                                      "rgba(255,255,255,0.04)",

                                                    textAlign:
                                                      "center",
                                                  }}
                                                >
                                                  <div
                                                    className="muted"
                                                    style={{
                                                      fontSize:
                                                        "10px",
                                                    }}
                                                  >
                                                    COMPETITION
                                                    POINTS
                                                  </div>

                                                  <strong>
                                                    {
                                                      player.competitionPoints
                                                    }
                                                  </strong>
                                                </div>
                                              </div>

                                              {/* PREDICTIONS */}

                                              <details
                                                style={{
                                                  marginTop:
                                                    "10px",
                                                }}
                                              >
                                                <summary
                                                  style={{
                                                    cursor:
                                                      "pointer",

                                                    fontWeight:
                                                      "600",

                                                    padding:
                                                      "6px 0",
                                                  }}
                                                >
                                                  View
                                                  Predictions
                                                </summary>

                                                <div
                                                  style={{
                                                    marginTop:
                                                      "6px",
                                                  }}
                                                >
                                                  {[
                                                    1,
                                                    2,
                                                    3,
                                                    4,
                                                    5,
                                                    6,
                                                    7,
                                                  ].map(
                                                    (
                                                      number
                                                    ) => {
                                                      const game =
                                                        player
                                                          .games[
                                                          number
                                                        ];

                                                      if (
                                                        !game
                                                      ) {
                                                        return null;
                                                      }

                                                      return (
                                                        <div
                                                          key={
                                                            number
                                                          }
                                                          style={{
                                                            padding:
                                                              "10px 2px",

                                                            borderBottom:
                                                              "1px solid rgba(255,255,255,0.06)",
                                                          }}
                                                        >
                                                          <div
                                                            className="muted"
                                                            style={{
                                                              fontSize:
                                                                "12px",
                                                            }}
                                                          >
                                                            G
                                                            {
                                                              number
                                                            }{" "}
                                                            •{" "}
                                                            {
                                                              game.home_team
                                                            }{" "}
                                                            v{" "}
                                                            {
                                                              game.away_team
                                                            }
                                                          </div>

                                                          <div
                                                            style={{
                                                              display:
                                                                "flex",

                                                              justifyContent:
                                                                "space-between",

                                                              gap:
                                                                "10px",

                                                              marginTop:
                                                                "5px",
                                                            }}
                                                          >
                                                            <span>
                                                              Pick:{" "}
                                                              <strong>
                                                                {
                                                                  game.prediction
                                                                }
                                                              </strong>
                                                            </span>

                                                            <strong>
                                                              {
                                                                game.points
                                                              }{" "}
                                                              pts
                                                            </strong>
                                                          </div>

                                                          <div
                                                            className="muted"
                                                            style={{
                                                              fontSize:
                                                                "12px",

                                                              marginTop:
                                                                "4px",
                                                            }}
                                                          >
                                                            Actual:{" "}
                                                            {
                                                              game.actual
                                                            }
                                                          </div>
                                                        </div>
                                                      );
                                                    }
                                                  )}
                                                </div>
                                              </details>
                                            </div>
                                          )
                                        )}
                                      </div>
                                    </div>
                                  </>
                                )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
                )}
              </div>
            );
          }
        )}
      </div>

      {/* ROUND RESULTS AND CUMULATIVE STANDINGS FOR EVERY GAME */}

      {gameSummaries.map((game) => (
        <div className="card" key={game.gameNumber}>
          <button
            type="button"
            onClick={() => setExpandedGameSummaries((current) => ({
              ...current,
              [game.gameNumber]: !current[game.gameNumber],
            }))}
            aria-expanded={Boolean(expandedGameSummaries[game.gameNumber])}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              padding: "0",
              margin: "0",
              border: "none",
              background: "transparent",
              color: "inherit",
              font: "inherit",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <h3 style={{ margin: 0 }}>🏆 Game {game.gameNumber} Summary</h3>
            <span aria-hidden="true" style={{ fontSize: "20px" }}>
              {expandedGameSummaries[game.gameNumber] ? "▲" : "▼"}
            </span>
          </button>

          {expandedGameSummaries[game.gameNumber] && (
          <div style={{ marginTop: "14px" }}>
          <div style={{ display: "flex", gap: "8px", marginBottom: "14px" }}>
            <button
              type="button"
              onClick={() => setGameSummaryView((current) => ({ ...current, [game.gameNumber]: "round" }))}
              aria-pressed={game.activeView === "round"}
              style={{
                flex: 1,
                padding: "10px 8px",
                borderRadius: "9px",
                border: game.activeView === "round" ? "2px solid #168bd0" : "1px solid rgba(255,255,255,0.18)",
                background: game.activeView === "round" ? "rgba(0,140,210,0.2)" : "rgba(255,255,255,0.04)",
                color: "inherit",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              Round results
            </button>
            <button
              type="button"
              onClick={() => setGameSummaryView((current) => ({ ...current, [game.gameNumber]: "overall" }))}
              aria-pressed={game.activeView === "overall"}
              style={{
                flex: 1,
                padding: "10px 8px",
                borderRadius: "9px",
                border: game.activeView === "overall" ? "2px solid #168bd0" : "1px solid rgba(255,255,255,0.18)",
                background: game.activeView === "overall" ? "rgba(0,140,210,0.2)" : "rgba(255,255,255,0.04)",
                color: "inherit",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              5-round overall
            </button>
          </div>

          {game.activeView === "round" ? (
            <>
              <p className="muted" style={{ marginTop: 0, marginBottom: "12px" }}>
                Each completed round is ranked by competition points.
              </p>
              {game.roundResults.length === 0 ? (
                <p className="muted">Round results will appear here when a round is completed.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {game.roundResults.map(({ round, players }) => {
                    const summaryRoundKey = `${game.gameNumber}-${round.id}`;
                    const isSummaryRoundOpen = Boolean(openSummaryRounds[summaryRoundKey]);
                    return (
                      <div key={round.id} style={{ padding: "10px", borderRadius: "10px", border: "1px solid rgba(0,140,210,0.45)" }}>
                        <button
                          type="button"
                          onClick={() => setOpenSummaryRounds((current) => ({ ...current, [summaryRoundKey]: !current[summaryRoundKey] }))}
                          aria-expanded={isSummaryRoundOpen}
                          style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "2px 0", border: 0, background: "transparent", color: "inherit", font: "inherit", fontWeight: "800", textAlign: "left", cursor: "pointer" }}
                        >
                          <span>ROUND {getGameRound(round.round_number)}</span>
                          <span aria-hidden="true">{isSummaryRoundOpen ? "▲" : "▼"}</span>
                        </button>
                        {isSummaryRoundOpen && (
                          <div style={{ marginTop: "10px" }}>
                            {players.length === 0 ? (
                              <p className="muted" style={{ margin: 0 }}>No scores recorded</p>
                            ) : (
                              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                {players.map((player) => (
                                  <div key={`${round.id}-${player.id}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px", borderRadius: "8px", background: player.position === 1 ? "rgba(245,200,66,0.12)" : "rgba(255,255,255,0.035)" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                                      <strong style={{ minWidth: "26px" }}>{player.position}{player.position === 1 ? "st" : player.position === 2 ? "nd" : player.position === 3 ? "rd" : "th"}</strong>
                                      <strong>{player.name}</strong>
                                    </div>
                                    <strong>{player.points} pts</strong>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <h4 style={{ marginTop: 0, marginBottom: "8px" }}>
                {game.isComplete ? "Final game results" : "Overall game standings so far"}
              </h4>
              {game.standings.length === 0 ? (
                <p className="muted">Standings will appear when competition points have been recorded.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {game.standings.map((player, index) => {
                    const position = index > 0 && player.points === game.standings[index - 1].points
                      ? game.standings[index - 1].position
                      : index + 1;
                    return (
                      <div key={player.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "9px 10px", borderRadius: "8px", background: position === 1 ? "rgba(245,200,66,0.12)" : "rgba(255,255,255,0.035)", border: position === 1 ? "1px solid #f5c842" : "1px solid rgba(255,255,255,0.08)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                          <strong style={{ minWidth: "22px" }}>{position}.</strong>
                          <strong>{player.name}</strong>
                          {position === 1 && !game.isComplete ? <span className="muted" style={{ fontSize: "11px" }}>LEADING</span> : null}
                        </div>
                        <strong>{player.points} pts</strong>
                      </div>
                    );
                  })}
                </div>
              )}
              {game.isComplete && game.winners.length > 0 ? (
                <div style={{ marginTop: "12px", padding: "12px", borderRadius: "10px", border: "2px solid #f5c842", background: "rgba(245,200,66,0.08)" }}>
                  <strong>🏆 GAME {game.gameNumber} WINNER{game.winners.length === 1 ? "" : "S"}: </strong>
                  {game.winners.map((winner) => `${winner.name} (${winner.points} pts)`).join(" • ")}
                </div>
              ) : (
                <p className="muted" style={{ marginTop: "10px", marginBottom: 0 }}>
                  The game winner will be declared after all five rounds are completed.
                </p>
              )}
            </>
          )}
          </div>
          )}
        </div>
      ))}

      {/* COMPETITION LEADERBOARD */}

      <div className="card">
        <h3
          style={{
            marginBottom:
              "4px",
          }}
        >
          🏆 Competition
          Leaderboard
        </h3>

        <p
          className="muted"
          style={{
            marginTop: "0",

            marginBottom:
              "16px",
          }}
        >
Current game points only. Previous games remain visible above but do not count towards this game's leaderboard.
        </p>

        {/* LEADERBOARD */}

        <div
          style={{
            display: "flex",

            flexDirection:
              "column",

            gap: "8px",
          }}
        >
          {leaderboard.length ===
          0 ? (
            <p className="muted">
              No completed
              rounds yet.
            </p>
          ) : (
            leaderboard.map(
              (player) => (
                <LeaderboardPlayer
                  key={
                    player.player_id
                  }
                  player={
                    player
                  }
                />
              )
            )
          )}
        </div>
      </div>
    </main>
  );
}

