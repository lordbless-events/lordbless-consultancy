document.addEventListener("DOMContentLoaded", () => {
    const backToTop = document.querySelector(".business-back-top");
    if (backToTop) {
        const updateVisibility = () => {
            backToTop.classList.toggle("is-visible", window.scrollY > 420);
        };

        window.addEventListener("scroll", updateVisibility, { passive: true });
        backToTop.addEventListener("click", () => {
            window.scrollTo({
                top: 0,
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
            });
        });
        updateVisibility();
    }

    const track = document.querySelector(".business-service-grid");
    const cards = track ? [...track.querySelectorAll(".business-service-card")] : [];
    const controls = document.querySelector(".business-service-carousel-controls");
    const previous = document.querySelector("[data-business-service-prev]");
    const next = document.querySelector("[data-business-service-next]");
    const dotsHost = document.querySelector("[data-business-service-dots]");
    const mobileCarousel = window.matchMedia("(max-width: 800px)");
    let dots = [];

    const activeIndex = () => {
        if (!track || !cards.length) return 0;
        const trackLeft = track.getBoundingClientRect().left;
        return cards.reduce((nearest, card, index) => {
            const distance = Math.abs(card.getBoundingClientRect().left - trackLeft);
            const nearestDistance = Math.abs(cards[nearest].getBoundingClientRect().left - trackLeft);
            return distance < nearestDistance ? index : nearest;
        }, 0);
    };

    const scrollToCard = card => {
        if (!track || !card) return;
        const offset = card.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;
        track.scrollTo({
            left: offset,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
        });
    };

    const syncCarousel = () => {
        if (!track || !cards.length) return;
        const index = activeIndex();
        const enabled = mobileCarousel.matches && track.scrollWidth > track.clientWidth + 2;
        if (controls) controls.hidden = !enabled;
        if (previous) previous.disabled = !enabled || index === 0;
        if (next) next.disabled = !enabled || index >= cards.length - 1;
        dots.forEach((dot, dotIndex) => dot.setAttribute("aria-current", String(index === dotIndex)));
    };

    if (track && cards.length && dotsHost && controls) {
        dotsHost.replaceChildren();
        dots = cards.map((card, index) => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.setAttribute("aria-label", `Show business service ${index + 1}: ${card.querySelector("h3")?.textContent.trim() || "service"}`);
            dot.setAttribute("aria-current", String(index === 0));
            dot.addEventListener("click", () => scrollToCard(card));
            dotsHost.append(dot);
            return dot;
        });
        previous?.addEventListener("click", () => scrollToCard(cards[Math.max(0, activeIndex() - 1)]));
        next?.addEventListener("click", () => scrollToCard(cards[Math.min(cards.length - 1, activeIndex() + 1)]));
        track.addEventListener("scroll", syncCarousel, { passive: true });
        window.addEventListener("resize", syncCarousel, { passive: true });
        mobileCarousel.addEventListener?.("change", syncCarousel);
        syncCarousel();
    }

    const whatsapp = document.querySelector(".business-floating-whatsapp");
    const floatingControls = [backToTop, whatsapp].filter(Boolean);
    const protectedActions = [...document.querySelectorAll(
        ".business-page a, .business-page button, .business-page summary, " +
        ".business-page h1, .business-page h2, .business-page h3, .business-page p"
    )];
    const updateFloatingClearance = () => {
        floatingControls.forEach(floating => {
            const floatingRect = floating.getBoundingClientRect();
            const obstructsContent = protectedActions.some(action => {
                if (floatingControls.includes(action) || action.closest("[hidden]")) return false;
                const style = window.getComputedStyle(action);
                if (style.visibility === "hidden" || style.display === "none") return false;
                const actionRect = action.getBoundingClientRect();
                if (actionRect.width <= 0 || actionRect.height <= 0) return false;
                return actionRect.left < floatingRect.right && actionRect.right > floatingRect.left &&
                    actionRect.top < floatingRect.bottom && actionRect.bottom > floatingRect.top;
            });
            floating.classList.toggle("is-obstructing", obstructsContent);
        });
    };
    if (floatingControls.length) {
        window.addEventListener("scroll", updateFloatingClearance, { passive: true });
        window.addEventListener("resize", updateFloatingClearance, { passive: true });
        window.addEventListener("load", updateFloatingClearance, { once: true });
        document.addEventListener("toggle", updateFloatingClearance, true);
        updateFloatingClearance();
    }
});
