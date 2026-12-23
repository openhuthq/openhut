export function overlayOpen() {
  return !!document.querySelector(':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popup-open]):not([inert], [inert] *, [aria-hidden=true], [data-ending-style], [data-closed])')
}
