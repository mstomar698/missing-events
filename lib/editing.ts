export type Field = {
  type: string;
  value?: string;
  defaultValue?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  options?: ArrayLike<{ selected: boolean; defaultSelected: boolean }>;
};

function changed(field: Field): boolean {
  if (field.options) {
    const options = Array.from(field.options);
    // With nothing marked by the page, a list starts on its first entry.
    const marked = options.findIndex((o) => o.defaultSelected);
    return options.findIndex((o) => o.selected) !== Math.max(0, marked);
  }
  if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked;
  return field.value !== field.defaultValue;
}

/**
 * Whether re-reading the page would disturb someone: they have ticked or typed
 * something, or their cursor is in a field. Boxes the page ticked itself do not count.
 */
export function isEditing(fields: ArrayLike<Field>, active: unknown): boolean {
  return Array.from(fields).some(
    (f) => changed(f) || (f === active && f.type !== "checkbox" && f.type !== "radio"),
  );
}
