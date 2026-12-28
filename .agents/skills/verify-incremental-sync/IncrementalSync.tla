-------------------------- MODULE IncrementalSync --------------------------
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS MaxLines, MaxSteps

LineKinds == {"P", "T"}

VARIABLES
  exists,
  lines,
  hasPartial,
  mtime,
  indexed,
  iMtime,
  iFileSize,
  iByteOffset,
  iHeadLines,
  iHeadPartial,
  iTrunc,
  iTurns,
  iTools,
  iErrors,
  iToolDups,
  iErrorDups,
  hasSession,
  sessionTrunc,
  isSynced,
  step

diskVars == <<exists, lines, hasPartial, mtime>>
dbVars == <<
  indexed, iMtime, iFileSize, iByteOffset, iHeadLines, iHeadPartial,
  iTrunc, iTurns, iTools, iErrors, iToolDups, iErrorDups, hasSession, sessionTrunc
>>
vars == <<diskVars, dbVars, isSynced, step>>

FileSize == IF exists THEN Len(lines) + (IF hasPartial THEN 1 ELSE 0) ELSE 0

TruncOf(k) == IF k = "T" THEN 1 ELSE 0

TurnsInRange(ls, lo, hi) ==
  { [off |-> i, kind |-> ls[i]] : i \in { j \in lo..hi : ls[j] = "P" } }

ToolsInRange(ls, lo, hi) ==
  { [off |-> i, seq |-> s] :
      i \in { j \in lo..hi : ls[j] = "P" },
      s \in {0, 1} }

ErrorsInRange(ls, lo, hi) ==
  { [off |-> i, seq |-> 0, kind |-> ls[i]] : i \in lo..hi }

RECURSIVE SumTrunc(_, _, _)
SumTrunc(ls, lo, hi) ==
  IF lo > hi THEN 0
  ELSE TruncOf(ls[lo]) + SumTrunc(ls, lo + 1, hi)

ExpectedTurns == IF exists THEN TurnsInRange(lines, 1, Len(lines)) ELSE {}
ExpectedTools == IF exists THEN ToolsInRange(lines, 1, Len(lines)) ELSE {}
ExpectedErrors == IF exists THEN ErrorsInRange(lines, 1, Len(lines)) ELSE {}
ExpectedTrunc == IF exists THEN SumTrunc(lines, 1, Len(lines)) ELSE 0

SmallSeqs ==
  { <<>> }
  \cup { <<a1>> : a1 \in LineKinds }
  \cup { <<a1, a2>> : a1, a2 \in LineKinds }

Init ==
  /\ exists = FALSE
  /\ lines = <<>>
  /\ hasPartial = FALSE
  /\ mtime = 0
  /\ indexed = FALSE
  /\ iMtime = 0
  /\ iFileSize = 0
  /\ iByteOffset = 0
  /\ iHeadLines = <<>>
  /\ iHeadPartial = FALSE
  /\ iTrunc = 0
  /\ iTurns = {}
  /\ iTools = {}
  /\ iErrors = {}
  /\ iToolDups = FALSE
  /\ iErrorDups = FALSE
  /\ hasSession = FALSE
  /\ sessionTrunc = 0
  /\ isSynced = TRUE
  /\ step = 0

AppendLine(k) ==
  /\ step < MaxSteps
  /\ Len(lines) < MaxLines
  /\ ~hasPartial
  /\ exists' = TRUE
  /\ lines' = Append(lines, k)
  /\ hasPartial' = FALSE
  /\ mtime' = mtime + 1
  /\ isSynced' = FALSE
  /\ step' = step + 1
  /\ UNCHANGED dbVars

WritePartial ==
  /\ step < MaxSteps
  /\ exists
  /\ ~hasPartial
  /\ hasPartial' = TRUE
  /\ mtime' = mtime + 1
  /\ isSynced' = FALSE
  /\ step' = step + 1
  /\ UNCHANGED <<exists, lines, dbVars>>

CompletePartial(k) ==
  /\ step < MaxSteps
  /\ exists
  /\ hasPartial
  /\ Len(lines) < MaxLines
  /\ lines' = Append(lines, k)
  /\ hasPartial' = FALSE
  /\ mtime' = mtime + 1
  /\ isSynced' = FALSE
  /\ step' = step + 1
  /\ UNCHANGED <<exists, dbVars>>

Rewrite(newLines) ==
  /\ step < MaxSteps
  /\ exists
  /\ newLines # <<>>
  /\ Len(newLines) <= MaxLines
  /\ newLines # lines
  /\ lines' = newLines
  /\ hasPartial' = FALSE
  /\ mtime' = mtime + 1
  /\ isSynced' = FALSE
  /\ step' = step + 1
  /\ UNCHANGED <<exists, dbVars>>

Remove ==
  /\ step < MaxSteps
  /\ exists
  /\ exists' = FALSE
  /\ lines' = <<>>
  /\ hasPartial' = FALSE
  /\ mtime' = mtime + 1
  /\ isSynced' = FALSE
  /\ step' = step + 1
  /\ UNCHANGED dbVars

ApplyParse(startOff, reset) ==
  LET baseTurns == IF reset THEN {} ELSE iTurns
      baseTools == IF reset THEN {} ELSE iTools
      baseErrors == IF reset THEN {} ELSE iErrors
      baseTrunc == IF reset THEN 0 ELSE iTrunc
      newTurns == TurnsInRange(lines, startOff + 1, Len(lines))
      newTools == ToolsInRange(lines, startOff + 1, Len(lines))
      newErrors == ErrorsInRange(lines, startOff + 1, Len(lines))
      nextTurns == baseTurns \cup newTurns
      nextTrunc == baseTrunc + SumTrunc(lines, startOff + 1, Len(lines))
  IN /\ indexed' = TRUE
     /\ iMtime' = mtime
     /\ iFileSize' = FileSize
     /\ iByteOffset' = Len(lines)
     /\ iHeadLines' = lines
     /\ iHeadPartial' = hasPartial
     /\ iTrunc' = nextTrunc
     /\ iTurns' = nextTurns
     /\ iTools' = baseTools \cup newTools
     /\ iErrors' = baseErrors \cup newErrors
     /\ iToolDups' = (iToolDups \/ (baseTools \cap newTools # {}))
     /\ iErrorDups' = (iErrorDups \/ (baseErrors \cap newErrors # {}))
     /\ hasSession' = (nextTurns # {})
     /\ sessionTrunc' = IF nextTurns # {} THEN nextTrunc ELSE 0

ClearDb ==
  /\ indexed' = FALSE
  /\ iMtime' = 0
  /\ iFileSize' = 0
  /\ iByteOffset' = 0
  /\ iHeadLines' = <<>>
  /\ iHeadPartial' = FALSE
  /\ iTrunc' = 0
  /\ iTurns' = {}
  /\ iTools' = {}
  /\ iErrors' = {}
  /\ iToolDups' = FALSE
  /\ iErrorDups' = FALSE
  /\ hasSession' = FALSE
  /\ sessionTrunc' = 0

Sync ==
  /\ step < MaxSteps
  /\ isSynced' = TRUE
  /\ step' = step + 1
  /\ UNCHANGED diskVars
  /\ IF ~exists THEN
       ClearDb
     ELSE IF indexed /\ iMtime = mtime /\ iFileSize = FileSize THEN
       UNCHANGED dbVars
     ELSE
       LET prefixMatches ==
             /\ indexed
             /\ FileSize >= iFileSize
             /\ iByteOffset <= FileSize
             /\ ~iHeadPartial
             /\ Len(iHeadLines) <= Len(lines)
             /\ iHeadLines = SubSeq(lines, 1, Len(iHeadLines))
       IN IF prefixMatches THEN
            ApplyParse(iByteOffset, FALSE)
          ELSE
            ApplyParse(0, TRUE)

FullSync ==
  /\ step < MaxSteps
  /\ isSynced' = TRUE
  /\ step' = step + 1
  /\ UNCHANGED diskVars
  /\ IF ~exists THEN
       ClearDb
     ELSE
       ApplyParse(0, TRUE)

Done ==
  /\ step = MaxSteps
  /\ UNCHANGED vars

Next ==
  \/ (\E k \in LineKinds : AppendLine(k))
  \/ WritePartial
  \/ (\E k \in LineKinds : CompletePartial(k))
  \/ (\E nl \in SmallSeqs : Rewrite(nl))
  \/ Remove
  \/ Sync
  \/ FullSync
  \/ Done

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ exists \in BOOLEAN
  /\ hasPartial \in BOOLEAN
  /\ (~exists => (lines = <<>> /\ ~hasPartial))
  /\ Len(lines) <= MaxLines
  /\ indexed \in BOOLEAN
  /\ isSynced \in BOOLEAN
  /\ iToolDups \in BOOLEAN
  /\ iErrorDups \in BOOLEAN
  /\ hasSession \in BOOLEAN
  /\ step \in 0..MaxSteps

ByteOffsetBound ==
  indexed => iByteOffset <= iFileSize

NoDuplicateKeys ==
  ~iToolDups /\ ~iErrorDups

OrphanFree ==
  /\ (~indexed => (iTurns = {} /\ iTools = {} /\ iErrors = {} /\ ~hasSession))
  /\ (hasSession <=> (iTurns # {}))

IncrementalEquivalence ==
  isSynced =>
    /\ indexed = exists
    /\ iByteOffset = (IF exists THEN Len(lines) ELSE 0)
    /\ iTurns = ExpectedTurns
    /\ iTools = ExpectedTools
    /\ iErrors = ExpectedErrors
    /\ iTrunc = ExpectedTrunc
    /\ hasSession = (ExpectedTurns # {})
    /\ sessionTrunc = (IF ExpectedTurns # {} THEN ExpectedTrunc ELSE 0)

IdempotentResync ==
  [][(isSynced /\ isSynced' /\ mtime' = mtime) => UNCHANGED dbVars]_vars

=============================================================================
