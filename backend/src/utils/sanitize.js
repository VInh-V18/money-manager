/**
 * Escape MySQL LIKE wildcard characters to prevent pattern injection.
 * Also trims whitespace and enforces a max length.
 *
 * MySQL LIKE special chars: % _ \
 * Sequelize still parameterizes the value (prevents actual SQL injection),
 * but without escaping the wildcards a user can craft patterns like
 * "%" to match everything, or "_____" to match any 5-char string —
 * causing full-table scans and unexpected result sets.
 */
export const escapeLike = (str, maxLen = 200) =>
  String(str || "")
    .trim()
    .slice(0, maxLen)
    // Thoat dau "\" truoc (vi no la ky tu thoat cua LIKE), roi moi thoat % va _
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
