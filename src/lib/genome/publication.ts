// A work type is source metadata, not verification of peer review or withdrawal status.
export function workTypeLabel(type?:string) {
  if(!type)return '';
  return type==='retraction'?'Retraction notice':type.replaceAll('-',' ');
}
