/** Chay truoc moi file test frontend (Vitest + jsdom): them matcher DOM (toBeInTheDocument...) va don DOM sau moi test. */

import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});
