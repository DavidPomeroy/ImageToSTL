import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest runs without globals here, so register Testing Library's cleanup
// explicitly (otherwise the DOM accumulates between tests).
afterEach(() => cleanup());
