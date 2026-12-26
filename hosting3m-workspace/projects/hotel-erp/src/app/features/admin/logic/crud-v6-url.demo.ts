/** Demo build only (file replacement): the public artifact must not carry a real webhook path. See `tools/demo-artifact/leak-check.sh`. */
export function crudV6Url(env: { apiUrl_crud: string; apiUrl_crud_v6?: string }): string {
  return env.apiUrl_crud_v6 ?? '';
}
