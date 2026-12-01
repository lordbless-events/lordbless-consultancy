document.addEventListener("DOMContentLoaded", () => {
    const carousel = document.querySelector(".europe-destinations");
    const carouselControls = document.querySelector(".europe-carousel-controls");
    if (carousel && carouselControls) {
        const slides = [...carousel.querySelectorAll(".europe-destination")];
        const pagination = carouselControls.querySelector(".europe-carousel-pagination");
        const previous = carouselControls.querySelector('[data-carousel-direction="previous"]');
        const next = carouselControls.querySelector('[data-carousel-direction="next"]');
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const dots = slides.map((slide, index) => {
            const country = slide.querySelector("figcaption strong")?.textContent.trim() || `Destination ${index + 1}`;
            slide.id ||= `europe-destination-${index + 1}`;
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = "europe-carousel-dot";
            dot.setAttribute("aria-label", `Show ${country}`);
            dot.setAttribute("aria-controls", slide.id);
            dot.addEventListener("click", () => showSlide(index));
            pagination?.append(dot);
            return dot;
        });
        let activeIndex = 0;
        let frame = 0;
        const setActive = index => {
            activeIndex = index;
            dots.forEach((dot, dotIndex) => {
                if (dotIndex === index) dot.setAttribute("aria-current", "true");
                else dot.removeAttribute("aria-current");
            });
            if (previous) previous.disabled = index === 0;
            if (next) next.disabled = index === slides.length - 1;
        };
        const showSlide = index => {
            const slide = slides[Math.max(0, Math.min(slides.length - 1, index))];
            if (!slide) return;
            carousel.scrollBy({
                left: slide.getBoundingClientRect().left - carousel.getBoundingClientRect().left,
                behavior: reduceMotion.matches ? "auto" : "smooth"
            });
        };
        const updateActive = () => {
            frame = 0;
            const box = carousel.getBoundingClientRect();
            const center = box.left + box.width / 2;
            let closest = 0;
            let distance = Infinity;
            slides.forEach((slide, index) => {
                const rect = slide.getBoundingClientRect();
                const candidate = Math.abs(rect.left + rect.width / 2 - center);
                if (candidate < distance) {
                    closest = index;
                    distance = candidate;
                }
            });
            setActive(closest);
        };
        carousel.addEventListener("scroll", () => {
            if (!frame) frame = window.requestAnimationFrame(updateActive);
        }, { passive: true });
        carousel.addEventListener("keydown", event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            showSlide(activeIndex + (event.key === "ArrowRight" ? 1 : -1));
        });
        previous?.addEventListener("click", () => showSlide(activeIndex - 1));
        next?.addEventListener("click", () => showSlide(activeIndex + 1));
        window.addEventListener("resize", updateActive, { passive: true });
        setActive(0);
    }

    const backToTop = document.querySelector(".tourism-back-top");
    if (backToTop) {
        const updateVisibility = () => backToTop.classList.toggle("is-visible", window.scrollY > 420);
        window.addEventListener("scroll", updateVisibility, { passive: true });
        window.addEventListener("resize", updateVisibility, { passive: true });
        backToTop.addEventListener("click", () => window.scrollTo({
            top: 0,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
        }));
        updateVisibility();
    }

    const floatingControls = [
        document.querySelector(".tourism-floating-whatsapp"),
        backToTop
    ].filter(Boolean);
    const protectedElements = [...document.querySelectorAll(
        ".tourism-page a, .tourism-page button, .tourism-page summary, .tourism-page h1, .tourism-page h2, .tourism-page h3, .tourism-page p, .tourism-page details"
    )];
    let scheduled = false;
    const updateClearance = () => {
        scheduled = false;
        floatingControls.forEach(control => {
            const box = control.getBoundingClientRect();
            const obstructs = protectedElements.some(element => {
                if (floatingControls.includes(element) || element.closest("[hidden]")) return false;
                const style = window.getComputedStyle(element);
                if (style.display === "none" || style.visibility === "hidden") return false;
                const rect = element.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0 && rect.left < box.right && rect.right > box.left &&
                    rect.top < box.bottom && rect.bottom > box.top;
            });
            control.classList.toggle("is-obstructing", obstructs);
        });
    };
    const scheduleClearance = () => {
        if (scheduled) return;
        scheduled = true;
        window.requestAnimationFrame(updateClearance);
    };
    if (floatingControls.length) {
        window.addEventListener("scroll", scheduleClearance, { passive: true });
        window.addEventListener("resize", scheduleClearance, { passive: true });
        document.addEventListener("toggle", scheduleClearance, true);
        window.addEventListener("load", scheduleClearance, { once: true });
        scheduleClearance();
    }
});
