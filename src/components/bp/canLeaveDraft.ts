export function canLeaveDraft(dirty: boolean) {
  return !dirty || window.confirm('选图和配阵尚未保存。离开后需要重新备战，确定离开？');
}
