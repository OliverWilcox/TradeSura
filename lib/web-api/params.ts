import { z } from "zod";
import { AdminApiError } from "@/lib/admin-api/route";

// Query and path rules shared by the /api/web/v1 routes (TradeSura_Web docs/openapi.yaml).

const pageNumber = z.coerce.number().int().min(1).max(10_000).default(1);

/** ?page=&size= with each list's own largest and default page size. */
export const pageQuery = (max: number, fallback: number) =>
  z.strictObject({ page: pageNumber, size: z.coerce.number().int().min(1).max(max).default(fallback) });

export const limitQuery = z.strictObject({ limit: z.coerce.number().int().min(1).max(20).default(10) });

const SLUG = /^[a-z0-9-]{1,60}$/;
const CODE = /^[A-Za-z0-9 -]{4,20}$/;
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;

/** A path part outside its pattern can't match anything, so it's a 404, not a 400. */
function shaped(value: string, pattern: RegExp): string {
  const v = decodeURIComponent(value);
  if (!pattern.test(v)) throw new AdminApiError(404, "NOT_FOUND", "Not found.");
  return v;
}

export const slugParam = (v: string) => shaped(v, SLUG);
export const codeParam = (v: string) => shaped(v, CODE);
export const tokenParam = (v: string) => shaped(v, TOKEN);
