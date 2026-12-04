"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Delays a card photo until the card is near the screen, or until the page has
 * loaded and the browser is idle (so the main banner / LCP paints first and
 * carousels that slide cards in sideways never show an empty box).
 *
 *   const [boxRef, showImage] = useDeferredImage();
 *   <div ref={boxRef}>{showImage && <Image ... />}</div>
 */
export default function useDeferredImage(rootMargin = "300px") {
  const ref = useRef(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin }
    );
    io.observe(el);

    const showAll = () => setShow(true);
    let timer, idle;
    const onLoad = () => {
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(showAll, { timeout: 4000 });
      else timer = setTimeout(showAll, 2000);
    };
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });

    return () => {
      io.disconnect();
      clearTimeout(timer);
      if (idle && "cancelIdleCallback" in window) window.cancelIdleCallback(idle);
      window.removeEventListener("load", onLoad);
    };
  }, [rootMargin]);

  return [ref, show];
}
