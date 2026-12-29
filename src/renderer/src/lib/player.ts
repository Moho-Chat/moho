/**
 * What a video player's frame may do: run, keep its own storage, open its site in the browser. Not take the window it is
 * in, start a download, or put up a dialog. Main refuses the first of those as well (see main/window-guard.ts).
 */
export const PLAYER_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation'
