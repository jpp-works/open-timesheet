import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Email outbox of the test app (end to end), separate from the development one. In the system's
 * temporary folder, outside OneDrive: deleting and rewriting it on every run gave EBUSY while
 * OneDrive was syncing it.
 */
export const E2E_OUTBOX = join(tmpdir(), "timesheet-e2e-outbox.jsonl");

/** Files (logos) of the test app, also outside OneDrive. */
export const E2E_STORAGE = join(tmpdir(), "timesheet-e2e-storage");

/**
 * Domains of copies of the sample company, one per test file of the shared structure: the files run
 * in parallel and each new sign-in cancels the same person's previous code, so none shares accounts
 * with another.
 */
export const SHELL_DOMAINS = {
  notifications: "sino.example",
  toasts: "avisos.example",
  password: "password.example",
  loading: "carregamento.example",
  shell: "barra.example",
  timesheet: "horas.example",
  submit: "submeter.example",
  vacation: "ferias.example",
  vacationUnlock: "desbloqueio-ferias.example",
  carryOver: "transitar-ferias.example",
  approvals: "aprovacoes.example",
  decide: "decidir.example",
  management: "gestao.example",
  dashboard: "painel.example",
  tutorial: "tutorial.example",
  motion: "movimento.example",
  journey: "percurso.example",
  a11y: "acessibilidade.example",
  authEndpoints: "enderecos-auth.example",
  firstAccess: "primeiro-acesso.example",
  headers: "cabecalhos.example",
} as const;

/** Developer only for the shared structure tests (the main one is used in the sign-in ones). */
export const SHELL_DEVELOPER = `developer@${SHELL_DOMAINS.shell}`;

/** Developer only for the security header tests (security-headers.spec.ts). */
export const HEADERS_DEVELOPER = "developer@cabecalhos-plataforma.example";

/** Developer only for the company panel tests (developer.spec.ts). */
export const PANEL_DEVELOPER = "developer@painel-plataforma.example";

/** Developer only for the accessibility tests (a11y.spec.ts). */
export const A11Y_DEVELOPER = "developer@acessibilidade-plataforma.example";
