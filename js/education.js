/* Global Education page navigation and accessible pathway carousel. */
document.addEventListener("DOMContentLoaded", () => {
    const menuButton = document.querySelector(".education-page .mobile-menu-button");
    const navigation = document.querySelector("#education-main-navigation");

    if (menuButton && navigation) {
        const closeMenu = () => {
            menuButton.setAttribute("aria-expanded", "false");
            menuButton.setAttribute("aria-label", "Open navigation menu");
            navigation.classList.remove("is-open");
        };

        menuButton.addEventListener("click", () => {
            const open = menuButton.getAttribute("aria-expanded") === "true";
            menuButton.setAttribute("aria-expanded", String(!open));
            menuButton.setAttribute("aria-label", open ? "Open navigation menu" : "Close navigation menu");
            navigation.classList.toggle("is-open", !open);
        });
        navigation.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
                closeMenu();
                menuButton.focus();
            }
        });
    }

    const track = document.querySelector("[data-pathway-track]");
    const cards = track ? [...track.querySelectorAll(".education-pathway-card")] : [];
    const previous = document.querySelector("[data-pathway-prev]");
    const next = document.querySelector("[data-pathway-next]");
    const dotsHost = document.querySelector("[data-pathway-dots]");
    const mobileCarousel = window.matchMedia("(max-width: 760px)");
    let dots = [];

    function getActiveIndex() {
        if (!track || !cards.length) return 0;
        const trackLeft = track.getBoundingClientRect().left;
        return cards.reduce((nearest, card, index) => {
            const distance = Math.abs(card.getBoundingClientRect().left - trackLeft);
            const nearestDistance = Math.abs(cards[nearest].getBoundingClientRect().left - trackLeft);
            return distance < nearestDistance ? index : nearest;
        }, 0);
    }

    function syncCarousel() {
        if (!track || !cards.length) return;
        const activeIndex = getActiveIndex();
        const enabled = mobileCarousel.matches && track.scrollWidth > track.clientWidth + 2;
        if (previous) previous.disabled = !enabled || activeIndex === 0;
        if (next) next.disabled = !enabled || activeIndex >= cards.length - 1;
        if (dotsHost) dotsHost.hidden = !enabled;
        dots.forEach((dot, index) => dot.setAttribute("aria-current", String(index === activeIndex)));
    }

    if (track && cards.length && dotsHost) {
        dotsHost.replaceChildren();
        dots = cards.map((card, index) => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.setAttribute("aria-label", "Show pathway " + (index + 1));
            dot.addEventListener("click", () => cards[index].scrollIntoView({
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                block: "nearest",
                inline: "start"
            }));
            dotsHost.append(dot);
            return dot;
        });
        previous?.addEventListener("click", () => {
            const index = Math.max(0, getActiveIndex() - 1);
            cards[index].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
        });
        next?.addEventListener("click", () => {
            const index = Math.min(cards.length - 1, getActiveIndex() + 1);
            cards[index].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
        });
        track.addEventListener("scroll", syncCarousel, { passive: true });
        window.addEventListener("resize", syncCarousel, { passive: true });
        mobileCarousel.addEventListener?.("change", syncCarousel);
        syncCarousel();
    }

    const backToTop = document.querySelector(".education-back-top");
    if (backToTop) {
        const updateBackToTop = () => backToTop.classList.toggle("is-visible", window.scrollY > 420);
        window.addEventListener("scroll", updateBackToTop, { passive: true });
        backToTop.addEventListener("click", () => window.scrollTo({
            top: 0,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
        }));
        updateBackToTop();
    }
});
