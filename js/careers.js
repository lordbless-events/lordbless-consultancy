/* Global Careers page navigation, pathway disclosure and carousel controls. */
document.addEventListener("DOMContentLoaded", () => {
    const menuButton = document.querySelector(".careers-page .mobile-menu-button");
    const navigation = document.querySelector("#careers-navigation");
    const closeMenu = () => {
        menuButton?.setAttribute("aria-expanded", "false");
        menuButton?.setAttribute("aria-label", "Open navigation menu");
        navigation?.classList.remove("is-open");
    };

    if (menuButton && navigation) {
        menuButton.addEventListener("click", () => {
            const open = menuButton.getAttribute("aria-expanded") === "true";
            menuButton.setAttribute("aria-expanded", String(!open));
            menuButton.setAttribute("aria-label", open ? "Open navigation menu" : "Close navigation menu");
            navigation.classList.toggle("is-open", !open);
        });
        navigation.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));
    }

    const pathwayButtons = [...document.querySelectorAll("[data-pathway]")];
    const closePathways = (except = null) => pathwayButtons.forEach(button => {
        const detail = document.getElementById(button.getAttribute("aria-controls"));
        const open = button === except;
        button.setAttribute("aria-expanded", String(open));
        const pathwayLabel = button.dataset.pathwayLabel || "career pathway";
        button.setAttribute("aria-label", `${open ? "Hide" : "Show"} ${pathwayLabel} details`);
        if (detail) detail.hidden = !open;
    });

    pathwayButtons.forEach(button => button.addEventListener("click", () => {
        const wasOpen = button.getAttribute("aria-expanded") === "true";
        closePathways(wasOpen ? null : button);
    }));

    const track = document.querySelector("[data-career-track]");
    const cards = track ? [...track.querySelectorAll(".career-pathway-card")] : [];
    const previous = document.querySelector("[data-career-prev]");
    const next = document.querySelector("[data-career-next]");
    const dotsHost = document.querySelector("[data-career-dots]");
    const mobileCarousel = window.matchMedia("(max-width: 760px)");
    let dots = [];

    const activeIndex = () => {
        if (!track || !cards.length) return 0;
        const left = track.getBoundingClientRect().left;
        return cards.reduce((nearest, card, index) => {
            const distance = Math.abs(card.getBoundingClientRect().left - left);
            const nearestDistance = Math.abs(cards[nearest].getBoundingClientRect().left - left);
            return distance < nearestDistance ? index : nearest;
        }, 0);
    };

    const scrollToCard = card => {
        const offset = card.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;
        track.scrollTo({ left: offset, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };

    const syncCarousel = () => {
        if (!track || !cards.length) return;
        const index = activeIndex();
        const enabled = mobileCarousel.matches && track.scrollWidth > track.clientWidth + 2;
        if (previous) previous.disabled = !enabled || index === 0;
        if (next) next.disabled = !enabled || index >= cards.length - 1;
        if (dotsHost) dotsHost.hidden = !enabled;
        dots.forEach((dot, dotIndex) => dot.setAttribute("aria-current", String(index === dotIndex)));
    };

    if (track && cards.length && dotsHost) {
        dotsHost.replaceChildren();
        dots = cards.map((card, index) => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.setAttribute("aria-label", `Show career pathway ${index + 1}`);
            dot.addEventListener("click", () => scrollToCard(card));
            dotsHost.append(dot);
            return dot;
        });
        previous?.addEventListener("click", () => {
            const index = Math.max(0, activeIndex() - 1);
            scrollToCard(cards[index]);
        });
        next?.addEventListener("click", () => {
            const index = Math.min(cards.length - 1, activeIndex() + 1);
            scrollToCard(cards[index]);
        });
        track.addEventListener("scroll", syncCarousel, { passive: true });
        window.addEventListener("resize", syncCarousel, { passive: true });
        mobileCarousel.addEventListener?.("change", syncCarousel);
        syncCarousel();
    }

    const destinationButtons = [...document.querySelectorAll("[data-destination]")];
    const destinationPanels = [...document.querySelectorAll("[data-destination-panel]")];
    let activeDestinationButton = null;
    const closeDestination = (restoreFocus = false) => {
        destinationPanels.forEach(panel => { panel.hidden = true; });
        destinationButtons.forEach(button => button.setAttribute("aria-expanded", "false"));
        if (restoreFocus) activeDestinationButton?.focus();
        activeDestinationButton = null;
    };

    destinationButtons.forEach(button => button.addEventListener("click", () => {
        const key = button.dataset.destination;
        const panel = destinationPanels.find(item => item.dataset.destinationPanel === key);
        const wasOpen = button.getAttribute("aria-expanded") === "true";
        closeDestination(false);
        if (!panel || wasOpen) return;
        activeDestinationButton = button;
        button.setAttribute("aria-expanded", "true");
        panel.hidden = false;
        panel.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
        const heading = panel.querySelector("h3");
        if (heading) {
            heading.tabIndex = -1;
            window.setTimeout(() => heading.focus({ preventScroll: true }), 120);
        }
    }));

    document.querySelectorAll("[data-destination-close]").forEach(button => button.addEventListener("click", () => closeDestination(true)));

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        if (menuButton?.getAttribute("aria-expanded") === "true") {
            closeMenu();
            menuButton.focus();
        }
        const openPathway = pathwayButtons.find(button => button.getAttribute("aria-expanded") === "true");
        if (openPathway) {
            closePathways();
            openPathway.focus();
        }
        if (destinationPanels.some(panel => !panel.hidden)) closeDestination(true);
    });

    const backToTop = document.querySelector(".careers-back-top");
    if (backToTop) {
        const updateBackToTop = () => backToTop.classList.toggle("is-visible", window.scrollY > 420);
        window.addEventListener("scroll", updateBackToTop, { passive: true });
        backToTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
        updateBackToTop();
    }

    const whatsapp = document.querySelector(".careers-floating-whatsapp");
    const floatingButtons = [backToTop, whatsapp].filter(Boolean);
    const protectedActions = [...document.querySelectorAll(
        ".careers-page a.button, .careers-page button, .careers-page .footer-column a, " +
        ".careers-page h1, .careers-page h2, .careers-page h3, .careers-page p"
    )];
    const updateFloatingClearance = () => {
        floatingButtons.forEach(floating => {
            const floatingRect = floating.getBoundingClientRect();
            const obstructsAction = protectedActions.some(action => {
                if (floatingButtons.includes(action)) return false;
                if (action.closest("[hidden]") || getComputedStyle(action).visibility === "hidden") return false;
                const actionRect = action.getBoundingClientRect();
                if (actionRect.width <= 0 || actionRect.height <= 0) return false;
                return actionRect.left < floatingRect.right && actionRect.right > floatingRect.left &&
                    actionRect.top < floatingRect.bottom && actionRect.bottom > floatingRect.top;
            });
            floating.classList.toggle("is-obstructing", obstructsAction);
        });
    };
    if (floatingButtons.length) {
        window.addEventListener("scroll", updateFloatingClearance, { passive: true });
        window.addEventListener("resize", updateFloatingClearance, { passive: true });
        updateFloatingClearance();
    }
});
