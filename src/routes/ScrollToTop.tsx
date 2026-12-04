import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * Start every navigation at the top.
 *
 * A single-page app keeps the scroll position across route changes, so following a
 * link from halfway down one page drops you halfway down the next one, which reads
 * as a broken page rather than a new one.
 *
 * Two exceptions are deliberate. An in-page hash scrolls to its section instead,
 * because client-side navigation never triggers the browser's native anchor jump.
 * And a POP, which is the back and forward buttons, keeps its position: returning
 * to where you were is the whole point of going back.
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    const prev = prevPathRef.current;
    prevPathRef.current = pathname;

    // Do not scroll window when switching chats/threads under /messages
    if (prev.startsWith("/messages") && pathname.startsWith("/messages")) {
      return;
    }

    // This navigation, not how the page was first loaded: arriving with the back button
    // must not switch scroll-to-top off for the rest of the visit.
    if (navigationType === "POP") return;

    if (hash) {
      // By id, so a hash that is not a valid selector (#1, say) cannot throw.
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (target) {
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        return;
      }
    }

    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, [pathname, hash, navigationType]);

  return null;
}
