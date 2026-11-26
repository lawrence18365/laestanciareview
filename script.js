// Soft IP Detection for Mexico
async function checkLocationAndSuggestLanguage() {
    // Only check if we haven't checked before
    if (localStorage.getItem('ratetap-lang-preference')) return;

    try {
        const response = await fetch('https://ipapi.co/json/');
        const data = await response.json();

        if (data.country_code === 'MX' && !window.location.pathname.includes('/es/')) {
            showLanguageSuggestion();
        }
    } catch (error) {
        console.log('Location check failed', error);
    }
}

const SPANISH_SLUG_MAP = {
    'restaurant-review-management-software': 'software-gestion-resenas-restaurantes'
};

const PAID_CONTACT_URL = 'https://app.ratetapmx.com/contacto';

const IMAGE_DIMENSIONS = {
    'assets/og-image.png': { width: 2848, height: 1504 },
    'graphic_sales.jpeg': { width: 1080, height: 1350 },
    'hero.png': { width: 1408, height: 768 },
    'assets/logo-new-small.webp': { width: 225, height: 150 },
    'logo-new-small.webp': { width: 225, height: 150 },
    'assets/grupo_estancia_group_logo-small.webp': { width: 160, height: 160 },
    'grupo_estancia_group_logo-small.webp': { width: 160, height: 160 },
    'assets/restaurant_atmosphere.webp': { width: 640, height: 640 },
    'restaurant_atmosphere.webp': { width: 640, height: 640 },
    'og-image.png': { width: 2848, height: 1504 },
    'optimized-image-example-1.webp': { width: 2752, height: 1536 }
};

function isSpanishPage() {
    return document.documentElement.lang.toLowerCase().startsWith('es');
}

const NAV_ATTRIBUTION = {
    '/es/software-gestion-resenas-restaurantes': {
        sourcePage: 'software-gestion-resenas-restaurantes',
        sourceCluster: 'spanish-bofu'
    },
    '/es/blog/restaurante-bajo-calificacion-google': {
        sourcePage: 'blog-restaurante-bajo-calificacion-google',
        sourceCluster: 'rating-recovery'
    }
};

function getCurrentPath() {
    const path = window.location.pathname || '/';

    if (window.location.protocol === 'file:') {
        const normalized = path.replace(/\\/g, '/');
        const knownPaths = [...Object.keys(NAV_ATTRIBUTION), '/es/blog', '/blog'];
        const matched = knownPaths.find(candidate => {
            return normalized.endsWith(`${candidate}.html`) || normalized.endsWith(`${candidate}/index.html`);
        });
        if (matched) return matched;
        if (normalized.endsWith('/index.html')) return '/';
    }

    const withoutIndex = path.replace(/index\.html$/, '');
    const withoutHtml = withoutIndex.replace(/\.html$/, '');
    return withoutHtml.replace(/\/+$/, '') || '/';
}

function getPrimaryCtaLabel() {
    return isSpanishPage() ? 'Contratar RateTap' : 'Start RateTap';
}

function getPricingHref() {
    return isSpanishPage() ? '/es/#pricing' : '/#pricing';
}

function getPaidContactUrl(link) {
    const url = new URL(PAID_CONTACT_URL);
    url.searchParams.set('offer', 'paid_checkout');
    url.searchParams.set('language', isSpanishPage() ? 'es' : 'en');
    url.searchParams.set('source_page', getPageIdentifier());
    url.searchParams.set('cta_context', getFunnelContext(link));
    preserveCampaignParams(url);
    return url;
}

function getNavbarElement() {
    return document.getElementById('navbar') || document.querySelector('.navbar');
}

function normalizeHref(href) {
    if (!href) return '';
    if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return href;
    }

    try {
        const url = new URL(href, window.location.href);
        // If it's a file:// protocol (local dev), just return the original href to avoid absolute file paths
        if (url.protocol === 'file:') return href;
        return `${url.pathname}${url.search}${url.hash}`;
    } catch (error) {
        return href;
    }
}

function getPageIdentifier() {
    const currentPath = getCurrentPath();
    if (currentPath === '/') return 'home';

    const segments = currentPath.split('/').filter(Boolean);
    return segments[segments.length - 1] || 'home';
}

function getFunnelContext(link) {
    if (!link) return 'inline';
    if (link.dataset.funnelContext) return link.dataset.funnelContext;
    if (link.closest('.nav-actions')) return 'nav';
    if (link.closest('.hero-cta')) return 'hero';
    if (link.closest('.blog-rail')) return 'blog_rail';
    if (link.closest('.blog-cta-card')) return 'blog_body';
    if (link.closest('.cta-content')) return 'signup_section';
    if (link.closest('.mobile-sticky-cta')) return 'mobile_sticky';
    if (link.closest('footer')) return 'footer';
    return 'inline';
}

function trackLeadEvent(eventName, payload = {}) {
    const eventPayload = {
        page_path: getCurrentPath(),
        page_title: document.title,
        page_language: isSpanishPage() ? 'es' : 'en',
        ...payload
    };

    if (Array.isArray(window.dataLayer)) {
        window.dataLayer.push({ event: eventName, ...eventPayload });
    }

    if (eventName === 'cta_click' && payload.offer === 'paid_checkout' && typeof window.fbq === 'function') {
        window.fbq('trackCustom', 'PaidCtaClick', eventPayload);
    }
}

function preserveCampaignParams(url) {
    const currentParams = new URLSearchParams(window.location.search || '');
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(param => {
        const value = currentParams.get(param);
        if (value && !url.searchParams.get(param)) {
            url.searchParams.set(param, value);
        }
    });
}

function buildFunnelUrl(link) {
    const rawHref = link.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#')) return null;

    let url;
    try {
        url = new URL(rawHref, window.location.href);
    } catch (error) {
        return null;
    }

    const paidContact = url.origin + url.pathname === PAID_CONTACT_URL;
    const offer = paidContact ? 'paid_checkout' : link.dataset.funnelOffer || url.searchParams.get('offer');
    if (!offer) return url;

    const sourcePage = link.dataset.sourcePage || url.searchParams.get('source_page') || getPageIdentifier();
    const sourceCluster = link.dataset.sourceCluster || url.searchParams.get('source_cluster') || '';
    const language = link.dataset.language || url.searchParams.get('language') || (isSpanishPage() ? 'es' : 'en');
    const ctaContext = link.dataset.funnelContext || url.searchParams.get('cta_context') || getFunnelContext(link);

    url.searchParams.set('offer', offer);
    url.searchParams.set('source_page', sourcePage);
    if (sourceCluster) {
        url.searchParams.set('source_cluster', sourceCluster);
    }
    url.searchParams.set('language', language);
    url.searchParams.set('cta_context', ctaContext);
    preserveCampaignParams(url);

    return url;
}

function getFunnelPayload(link) {
    const url = buildFunnelUrl(link);
    const searchParams = url ? url.searchParams : new URLSearchParams();

    return {
        offer: searchParams.get('offer') || '',
        source_page: link.dataset.sourcePage || searchParams.get('source_page') || getPageIdentifier(),
        source_cluster: link.dataset.sourceCluster || searchParams.get('source_cluster') || '',
        cta_context: searchParams.get('cta_context') || getFunnelContext(link),
        destination: url ? normalizeHref(url.toString()) : `${getCurrentPath()}${link.getAttribute('href') || ''}`,
        link_label: (link.textContent || '').trim()
    };
}

function configurePaidCtas() {
    const attribution = NAV_ATTRIBUTION[getCurrentPath()];
    const navCta = getNavCtaLink();
    if (attribution && navCta) {
        Object.assign(navCta.dataset, attribution);
    }
}

function wireFunnelLinks() {
    const funnelLinks = document.querySelectorAll('a[data-funnel-offer], a[href*="offer="]');

    funnelLinks.forEach(link => {
        const trackedUrl = buildFunnelUrl(link);
        if (trackedUrl && !link.getAttribute('href').startsWith('#')) {
            const nextHref = trackedUrl.origin === window.location.origin
                ? normalizeHref(trackedUrl.toString())
                : trackedUrl.toString();
            link.setAttribute('href', nextHref);
        }

        if (link.dataset.funnelBound === 'true') return;

        link.addEventListener('click', () => {
            const payload = getFunnelPayload(link);
            trackLeadEvent('cta_click', {
                ...payload,
                cta_label: (link.textContent || '').trim().slice(0, 80),
                cta_destination: link.getAttribute('href') || '',
                cta_section: payload.cta_context
            });
        });

        link.dataset.funnelBound = 'true';
    });
}

// Delegated handler: fires cta_click for any .btn link or [data-cta] element
// not already bound by wireFunnelLinks, and whatsapp_click for wa.me links.
function wireGenericCtas() {
    if (document.body.dataset.ctaDelegationBound === 'true') return;
    document.body.dataset.ctaDelegationBound = 'true';

    document.addEventListener('click', (event) => {
        const link = event.target.closest('a');
        if (!link) return;

        const href = link.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;

        const ctaLabel = (link.textContent || '').trim().slice(0, 80);
        const ctaSection = getFunnelContext(link);

        if (/^https?:\/\/(wa\.me|api\.whatsapp\.com)/i.test(href)) {
            trackLeadEvent('whatsapp_click', {
                whatsapp_destination: href,
                cta_label: ctaLabel,
                cta_section: ctaSection
            });
            return;
        }

        if (link.dataset.funnelBound === 'true') return;

        if (link.matches('a.btn') || link.matches('[data-cta]')) {
            trackLeadEvent('cta_click', {
                cta_label: ctaLabel,
                cta_destination: href,
                cta_section: ctaSection
            });
        }
    }, true);
}

function showLanguageSuggestion() {
    const banner = document.createElement('div');
    banner.className = 'language-suggestion-banner';
    banner.innerHTML = `
        <div class="suggestion-content">
            <p><i class="fa-solid fa-earth-americas"></i> <strong>Hola!</strong> Parece que estás en México.</p>
            <p>¿Prefieres ver el sitio en Español?</p>
            <div class="suggestion-actions">
                <button onclick="redirectToSpanish()" class="btn-banner-primary">Sí, cambiar a Español</button>
                <button onclick="dismissSuggestion()" class="btn-banner-secondary">No, keep English</button>
            </div>
        </div>
    `;
    document.body.appendChild(banner);

    // Add FLAT DESIGN styles for the banner dynamically
    const style = document.createElement('style');
    style.textContent = `
        .language-suggestion-banner {
            position: fixed;
            bottom: 24px;
            right: 24px;
            background: #FFFFFF;
            padding: 24px;
            border: 2px solid #E5E7EB; /* Flat border */
            width: 340px;
            z-index: 10000;
            animation: slideUp 0.4s ease-out;
        }
        .suggestion-content p {
            margin-bottom: 8px;
            color: #111827;
            font-size: 1rem;
            line-height: 1.4;
        }
        .suggestion-actions {
            display: flex;
            flex-direction: column;
            gap: 12px;
            margin-top: 20px;
        }
        .btn-banner-primary {
            background: var(--brand-charcoal);
            color: white;
            border: none;
            padding: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: transform 0.2s;
            font-family: 'Outfit', sans-serif;
        }
        .btn-banner-primary:hover {
            background: #000;
            transform: scale(1.02);
        }
        .btn-banner-secondary {
            background: #F3F4F6;
            color: #111827;
            border: none;
            padding: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: transform 0.2s;
            font-family: 'Outfit', sans-serif;
        }
        .btn-banner-secondary:hover {
            background: #E5E7EB;
            transform: scale(1.02);
        }
        @keyframes slideUp {
            from { transform: translateY(20px); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
        }
        @media (max-width: 480px) {
            .language-suggestion-banner {
                left: 16px;
                right: 16px;
                width: auto;
                bottom: 16px;
            }
        }
    `;
    document.head.appendChild(style);
}

window.redirectToSpanish = function () {
    localStorage.setItem('ratetap-lang-preference', 'es');
    const currentPath = window.location.pathname.replace(/\/+$/, '');
    const query = window.location.search || '';
    const hash = window.location.hash || '';

    if (currentPath === '/es' || currentPath.startsWith('/es/')) {
        return;
    }

    let pageName = currentPath.split('/').pop();

    // If clean URL is used, pageName might be empty (root) or just the slug
    if (!pageName || pageName === 'index' || pageName === 'index.html') {
        window.location.href = `/es/${query}${hash}`;
    } else {
        // Remove .html extension if present (for local testing)
        pageName = pageName.replace('.html', '');
        const translatedSlug = SPANISH_SLUG_MAP[pageName] || pageName;
        window.location.href = `/es/${translatedSlug}${query}${hash}`;
    }
}

window.dismissSuggestion = function () {
    localStorage.setItem('ratetap-lang-preference', 'en');
    const banner = document.querySelector('.language-suggestion-banner');
    if (banner) banner.remove();
}

function applyImagePerformanceTweaks() {
    const images = document.querySelectorAll('img');
    images.forEach(image => {
        const src = image.getAttribute('src') || '';
        const cleanSrc = src.split('?')[0];
        const fileName = cleanSrc.split('/').pop();
        const directMatch = IMAGE_DIMENSIONS[cleanSrc] || IMAGE_DIMENSIONS[fileName];
        if (directMatch) {
            if (!image.getAttribute('width')) image.setAttribute('width', String(directMatch.width));
            if (!image.getAttribute('height')) image.setAttribute('height', String(directMatch.height));
        }

        if (!image.getAttribute('decoding')) {
            image.setAttribute('decoding', 'async');
        }

        if (!image.getAttribute('loading')) {
            const isCritical = Boolean(image.closest('nav, header, .hero'));
            image.setAttribute('loading', isCritical ? 'eager' : 'lazy');
        }
    });
}

function insertTrustStrip() {
    if (document.querySelector('.trust-strip') || document.querySelector('.hero-trust') || document.querySelector('.hero-proof-row')) return;

    const heroSection = document.querySelector('section.hero')
        || document.querySelector('section.section.bg-muted[style*="padding-top"]');
    if (!heroSection) return;

    const items = isSpanishPage()
        ? ['23,664 reseñas capturadas', '12 sucursales', '4.5–4.8★ en Google hoy']
        : ['23,664 reviews captured', '12 locations', '4.5–4.8★ on Google today'];

    const trustStrip = document.createElement('section');
    trustStrip.className = 'trust-strip reveal';
    trustStrip.innerHTML = `
        <div class="container trust-strip-inner">
            <div class="trust-item"><i class="fa-solid fa-star"></i><span>${items[0]}</span></div>
            <div class="trust-item"><i class="fa-solid fa-store"></i><span>${items[1]}</span></div>
            <div class="trust-item"><i class="fa-solid fa-chart-line"></i><span>${items[2]}</span></div>
        </div>
    `;

    heroSection.insertAdjacentElement('afterend', trustStrip);
}

function removeFooterPlaceholderLinks() {
    const placeholders = document.querySelectorAll('footer a[href="#"], .footer a[href="#"]');
    placeholders.forEach(link => {
        const label = (link.textContent || '').trim().toLowerCase();
        const isContactLink = label === 'contact' || label === 'contacto';
        if (isContactLink) {
            link.setAttribute('href', getPaidContactUrl(link).toString());
            return;
        }

        const listItem = link.closest('li');
        if (listItem) {
            listItem.remove();
        } else {
            link.remove();
        }
    });
}

function repairBrokenContactAnchors() {
    const hasContactSection = Boolean(document.getElementById('contact'));
    if (hasContactSection) return;

    const fallbackHref = getPricingHref();
    document.querySelectorAll('a[href="#contact"], a[href="/#contact"]').forEach(link => {
        link.setAttribute('href', fallbackHref);
    });
}

function getNavCtaLink() {
    return document.querySelector('.nav-actions a[data-funnel-context="nav"][href]');
}

// Mirrors the header CTA: same href, with cta_context swapped to mobile_sticky.
function getMirroredCtaHref(sourceLink) {
    const rawHref = sourceLink?.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('#')) return rawHref;

    try {
        const url = new URL(rawHref, window.location.href);
        url.searchParams.set('cta_context', 'mobile_sticky');
        return url.origin === window.location.origin ? normalizeHref(url.toString()) : url.toString();
    } catch (error) {
        return rawHref;
    }
}

function injectMobileStickyCta() {
    if (document.querySelector('.mobile-sticky-cta, .hero[data-photo-hero], .hero--photo')) return;

    const primaryActions = document.querySelectorAll('main .btn-primary, .stripe-btn');
    const sourceLink = getNavCtaLink()
        || document.querySelector('.hero a.btn.btn-primary[href]')
        || document.querySelector('a.btn.btn-primary[href]');
    const label = getPrimaryCtaLabel();

    const ctaBar = document.createElement('div');
    ctaBar.className = 'mobile-sticky-cta';
    ctaBar.innerHTML = '<a class="btn btn-primary mobile-sticky-cta-btn"></a>';
    document.body.appendChild(ctaBar);
    document.body.classList.add('has-mobile-sticky-cta');

    const stickyLink = ctaBar.querySelector('a');
    stickyLink.textContent = label;
    stickyLink.dataset.funnelContext = 'mobile_sticky';
    if (sourceLink) {
        ['funnelOffer', 'sourcePage', 'sourceCluster', 'language'].forEach(key => {
            if (sourceLink.dataset[key]) {
                stickyLink.dataset[key] = sourceLink.dataset[key];
            }
        });
    }

    stickyLink.setAttribute(
        'href',
        getMirroredCtaHref(sourceLink) || getPaidContactUrl(stickyLink).toString()
    );

    if (primaryActions.length && 'IntersectionObserver' in window) {
        const visibleActions = new Set();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) visibleActions.add(entry.target);
                else visibleActions.delete(entry.target);
            }
            ctaBar.hidden = visibleActions.size > 0;
        });
        primaryActions.forEach(action => observer.observe(action));
    }
}

// Mobile menu toggle
function setMobileMenuState(isActive) {
    const navMenu = document.querySelector('.nav-menu');
    if (!navMenu) return;

    const navToggle = document.querySelector('.nav-toggle');
    const navbar = getNavbarElement();

    navMenu.classList.toggle('active', isActive);
    document.body.classList.toggle('nav-open', isActive);

    if (navbar) {
        navbar.classList.toggle('menu-open', isActive);
    }

    if (navToggle) {
        navToggle.classList.toggle('active', isActive);
        navToggle.setAttribute('aria-expanded', isActive ? 'true' : 'false');
        navToggle.setAttribute('aria-label', isActive ? 'Close navigation menu' : 'Open navigation menu');
        navToggle.innerHTML = isActive
            ? '<i class="fa-solid fa-xmark"></i>'
            : '<i class="fa-solid fa-bars"></i>';
    }
}

function toggleMobileMenu() {
    const navMenu = document.querySelector('.nav-menu');
    if (!navMenu) return;

    const isActive = navMenu.classList.contains('active');
    setMobileMenuState(!isActive);
}

function closeMobileMenu() {
    setMobileMenuState(false);
}

function ensureMobileMenuToggle() {
    const navbar = getNavbarElement();
    const navMenu = document.querySelector('.nav-menu');
    if (!navMenu || !navbar) return;

    let navToggle = document.querySelector('.nav-toggle');
    if (!navToggle) {
        navToggle = document.createElement('button');
        navToggle.type = 'button';
        navToggle.className = 'nav-toggle';
        navToggle.innerHTML = '<i class="fa-solid fa-bars"></i>';
        navToggle.setAttribute('aria-label', 'Open navigation menu');
        const navActions = navbar.querySelector('.nav-actions');
        if (navActions) {
            navActions.insertAdjacentElement('afterend', navToggle);
        } else {
            navbar.appendChild(navToggle);
        }
    }

    if (!navMenu.id) {
        navMenu.id = 'nav-menu';
    }

    navToggle.setAttribute('aria-controls', navMenu.id);
    navToggle.setAttribute('aria-expanded', navMenu.classList.contains('active') ? 'true' : 'false');

    if (navToggle.dataset.mobileNavBound !== 'true') {
        navToggle.addEventListener('click', toggleMobileMenu);
        navToggle.dataset.mobileNavBound = 'true';
    }

    if (navMenu.dataset.mobileNavLinksBound !== 'true') {
        navMenu.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', closeMobileMenu);
        });
        navMenu.dataset.mobileNavLinksBound = 'true';
    }

    if (document.body.dataset.mobileNavOutsideBound !== 'true') {
        document.addEventListener('click', (event) => {
            if (!document.body.classList.contains('nav-open')) return;
            // composedPath() is captured at dispatch, so it still holds the navbar
            // when the toggle click replaced its icon child (event.target detached).
            if (!event.composedPath().includes(navbar)) {
                closeMobileMenu();
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                closeMobileMenu();
            }
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth > 768) {
                closeMobileMenu();
            }
        });

        document.body.dataset.mobileNavOutsideBound = 'true';
    }

    setMobileMenuState(navMenu.classList.contains('active'));
}

function updateFaqIndicator(question, isExpanded) {
    const icon = question.querySelector('i');
    if (icon) {
        icon.classList.remove('fa-plus', 'fa-minus', 'fa-chevron-down', 'fa-chevron-up');
        icon.classList.add(isExpanded ? 'fa-minus' : 'fa-plus');
        icon.style.transform = '';
    }

    const textToggle = question.querySelector('.faq-toggle');
    if (textToggle) {
        textToggle.textContent = isExpanded ? '-' : '+';
    }

    question.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    // Check location
    checkLocationAndSuggestLanguage();

    // Quick-win UX enhancements
    applyImagePerformanceTweaks();
    configurePaidCtas();
    insertTrustStrip();
    removeFooterPlaceholderLinks();
    repairBrokenContactAnchors();

    // Mobile menu toggle
    ensureMobileMenuToggle();
    injectMobileStickyCta();
    wireFunnelLinks();
    wireGenericCtas();

    // FAQ Accordion
    const faqItems = document.querySelectorAll('.faq-item');
    faqItems.forEach(item => {
        const question = item.querySelector('.faq-question');
        if (!question) return;

        updateFaqIndicator(question, item.classList.contains('active'));
        question.addEventListener('click', () => {
            const isActive = item.classList.contains('active');

            // Close others (optional, keep if you want accordion style)
            // faqItems.forEach(faqItem => faqItem.classList.remove('active'));

            if (isActive) {
                item.classList.remove('active');
                updateFaqIndicator(question, false);
            } else {
                item.classList.add('active');
                updateFaqIndicator(question, true);
            }
        });
    });

    // Language switcher in navbar
    const langBtns = document.querySelectorAll('.lang-btn');
    langBtns.forEach(btn => {
        btn.addEventListener('click', function (event) {
            const lang = this.getAttribute('data-lang');
            if (lang === 'es') {
                event.preventDefault();
                redirectToSpanish();
            } else if (lang === 'en') {
                localStorage.setItem('ratetap-lang-preference', 'en');
            }
        });
    });

    // Intersection Observer for Reveal Animations. Content remains visible unless
    // the browser supports the animation and the visitor has not reduced motion.
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if ('IntersectionObserver' in window && !reducedMotion) {
        const observerOptions = {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px'
        };

        try {
            const revealObserver = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('revealed');
                        // Optional: stop observing once revealed
                        // revealObserver.unobserve(entry.target);
                    }
                });
            }, observerOptions);

            document.documentElement.classList.add('reveal-enabled');
            document.querySelectorAll('.reveal').forEach(el => {
                revealObserver.observe(el);
            });
        } catch (error) {
            document.documentElement.classList.remove('reveal-enabled');
        }
    }

    // Header Scroll Effect
    const navbar = getNavbarElement();
    let lastScrollY = window.scrollY;

    function handleScroll() {
        if (!navbar) return;
        const currentScrollY = window.scrollY;
        const isMenuOpen = navbar.classList.contains('menu-open');

        if (!isMenuOpen && currentScrollY > lastScrollY && currentScrollY > 100) {
            navbar.classList.add('nav-hidden');
        } else {
            navbar.classList.remove('nav-hidden');
        }

        // Add shadow/background on scroll
        if (currentScrollY > 50) {
            navbar.style.backgroundColor = 'rgba(255, 255, 255, 0.9)';
            navbar.style.boxShadow = '0 10px 30px -10px rgba(0, 0, 0, 0.1)';
        } else {
            navbar.style.backgroundColor = 'rgba(255, 255, 255, 0.7)';
            navbar.style.boxShadow = 'inset 0 1px 1px rgba(255, 255, 255, 0.9), 0 8px 32px rgba(0, 0, 0, 0.04)';
        }

        lastScrollY = currentScrollY;
    }
    if (navbar) {
        window.addEventListener('scroll', handleScroll, { passive: true });
        handleScroll(); // Check initial state
    }

    // Mouse Move Parallax for Hero Metrics (3D Depth Effect)
    const hero = document.querySelector('.hero');
    if (hero) {
        hero.addEventListener('mousemove', (e) => {
            const moveX = (e.clientX - window.innerWidth / 2) * 0.01;
            const moveY = (e.clientY - window.innerHeight / 2) * 0.01;

            const metrics = document.querySelectorAll('.hero-fullscreen-bg .metric');
            metrics.forEach((metric, index) => {
                const depth = (index + 1) * 2; // Different depth for each card
                metric.style.transform = `translate(${moveX * depth}px, ${moveY * depth}px)`;
            });
        });

        // Reset on mouse leave
        hero.addEventListener('mouseleave', () => {
            const metrics = document.querySelectorAll('.hero-fullscreen-bg .metric');
            metrics.forEach(metric => {
                metric.style.transform = 'translate(0, 0)';
            });
        });
    }
});
