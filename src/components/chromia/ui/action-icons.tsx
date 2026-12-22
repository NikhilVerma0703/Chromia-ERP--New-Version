/**
 * The Action column's two buttons (22 Dec 2026, Tables B): Edit and Delete as
 * icons, always in the same place at the end of the row. Each keeps its name
 * for a screen reader (`aria-label`, naming the slab) and as a tooltip. 32px
 * under a mouse, 44px where the pointer is a finger (`.icon-action`,
 * globals.css). `inline-flex` and `rounded-lg` stay here: the touch rules read them.
 */
export const editIconButton = 'icon-action icon-edit inline-flex rounded-lg';
export const deleteIconButton = 'icon-action icon-delete inline-flex rounded-lg';
/** The two side by side at the row's end. */
export const actionButtons = 'flex justify-end gap-1.5';

/*
 * The drawings are globals.css's (`.icon-pen`, `.icon-bin`, `.icon-send`), in
 * the button's own colour: a list repeats them on every row.
 */
export function EditIcon() {
  return <span className="icon-pen" aria-hidden="true" />;
}

export function DeleteIcon() {
  return <span className="icon-bin" aria-hidden="true" />;
}

/** Before "Send" and "Move" in a row's form. */
export function SendIcon() {
  return <span className="icon-send" aria-hidden="true" />;
}
