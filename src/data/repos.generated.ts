import type { RepoNode } from '../canvas/RepoGraph';

/**
 * s3 的仓库数据。16 项全部来自 2026-12-05 本次会话对工作区的实测
 * （`git -C <dir> rev-list --count HEAD` 与 `git log -1 --format=%cs`），
 * 不是估计值，也没有为此编造仓库。
 *
 * 采集命令：对工作区每个带 .git 的目录跑
 * `git rev-list --count HEAD` 与 `git log -1 --format=%cs`。
 *
 * 提交数按降序排——图谱的条长就是它，顺序乱读起来要来回找。
 * `lastCommit` 是该仓库最后一次提交的日期（YYYY-MM-DD）。
 */
export const repos: RepoNode[] = [
  { id: 'molcosmos', lastCommit: '2026-11-21', commitCount: 63 },
  { id: 'neuroatlas', lastCommit: '2026-11-18', commitCount: 36 },
  { id: 'room-of-light', lastCommit: '2026-11-29', commitCount: 35 },
  { id: 'nephron', lastCommit: '2026-11-21', commitCount: 30 },
  { id: 'software-schoolwork-lifemap', lastCommit: '2026-10-21', commitCount: 20 },
  { id: 'seqlens', lastCommit: '2026-11-17', commitCount: 18 },
  { id: 'synteny', lastCommit: '2026-10-29', commitCount: 15 },
  { id: 'seqlens-apple', lastCommit: '2026-10-27', commitCount: 13 },
  { id: 'github-profile-clone', lastCommit: '2026-11-18', commitCount: 10 },
  { id: 'agent-skills', lastCommit: '2026-12-04', commitCount: 8 },
  { id: 'phylo-studio', lastCommit: '2026-10-26', commitCount: 7 },
  { id: 'sound-constellation', lastCommit: '2026-11-19', commitCount: 5 },
  { id: 'agenttrace', lastCommit: '2026-12-05', commitCount: 5 },
  { id: 'seqlens-light', lastCommit: '2026-10-27', commitCount: 4 },
  { id: 'style-recipe', lastCommit: '2026-11-29', commitCount: 3 },
  { id: 'motion-reel', lastCommit: '2026-11-12', commitCount: 1 },
];
