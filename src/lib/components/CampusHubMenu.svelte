<script>
    import { createEventDispatcher } from 'svelte';
    const dispatch = createEventDispatcher();
    
    let isHovered = false;
    let searchQuery = '';
    let isSearchFocused = false;

    // Data for quick access and recents
    const quickAccess = [
        { name: 'Library', icon: '📚' },
        { name: 'Cafeteria', icon: '☕' },
        { name: 'Auditorium', icon: '🎤' },
        { name: 'Labs', icon: '🔬' }
    ];

    const recentSearches = [
        'Block 4',
        'Open Auditorium',
        'Main Gate'
    ];

    function handleNavigate(name) {
        dispatch('navigate', { name });
    }
</script>

<div 
    class="campus-hub-wrapper"
    on:mouseenter={() => isHovered = true}
    on:mouseleave={() => isHovered = false}
>
    <!-- Trigger Button -->
    <button class="hub-btn">
        <span class="icon">🏢</span>
        <span class="text">Campus Hub</span>
    </button>

    <!-- Popup Panel -->
    <div class="hub-popup" class:visible={isHovered}>
        <div class="popup-content">
            
            <!-- 1. Search Bar -->
            <div class="search-section" class:focused={isSearchFocused}>
                <span class="search-icon">🔍</span>
                <input 
                    type="text" 
                    placeholder="Search campus places..."
                    bind:value={searchQuery}
                    on:focus={() => isSearchFocused = true}
                    on:blur={() => isSearchFocused = false}
                />
            </div>

            <!-- 2. Quick Access -->
            <div class="section">
                <h3>Quick Access</h3>
                <div class="quick-grid">
                    {#each quickAccess as item}
                        <button class="quick-btn" on:click={() => handleNavigate(item.name)}>
                            <span class="quick-icon">{item.icon}</span>
                            <span class="quick-name">{item.name}</span>
                        </button>
                    {/each}
                </div>
            </div>

            <!-- 3. Recent Searches -->
            <div class="section">
                <h3>Recent Searches</h3>
                <div class="recent-list">
                    {#each recentSearches as recent}
                        <button class="recent-btn" on:click={() => handleNavigate(recent)}>
                            <span class="recent-icon">🕒</span>
                            <span class="recent-name">{recent}</span>
                        </button>
                    {/each}
                </div>
            </div>

        </div>
    </div>
</div>

<style>
    .campus-hub-wrapper {
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 2000; /* Float above map and other elements */
        display: flex;
        flex-direction: column;
        align-items: flex-end;
    }

    /* --- Button Styles --- */
    .hub-btn {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px 24px;
        border-radius: 30px;
        border: 1px solid rgba(255, 255, 255, 0.4);
        background: rgba(255, 255, 255, 0.7);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
        color: #1e293b;
        font-weight: 700;
        font-size: 15px;
        cursor: pointer;
        transition: all 0.4s cubic-bezier(0.25, 1, 0.5, 1);
    }

    .hub-btn .icon {
        font-size: 18px;
    }

    /* Hover State for Button */
    .campus-hub-wrapper:hover .hub-btn {
        transform: translateY(-3px);
        background: rgba(255, 255, 255, 0.9);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.15);
        border-color: rgba(255, 255, 255, 0.6);
    }

    /* --- Popup Panel Styles --- */
    .hub-popup {
        position: absolute;
        top: 100%; /* Position below button */
        right: 0;
        margin-top: 16px;
        width: 340px;
        
        /* Glassmorphism base */
        background: rgba(255, 255, 255, 0.75);
        backdrop-filter: blur(28px) saturate(150%);
        -webkit-backdrop-filter: blur(28px) saturate(150%);
        border: 1px solid rgba(255, 255, 255, 0.5);
        border-radius: 24px;
        box-shadow: 
            0 25px 50px rgba(0, 0, 0, 0.15), 
            inset 0 0 0 1px rgba(255, 255, 255, 0.5); /* smooth border glow */
        
        /* Hidden State */
        opacity: 0;
        visibility: hidden;
        /* Slight scale up and slide down for cinematic feel */
        transform: translateY(-15px) scale(0.96);
        transform-origin: top right;
        transition: all 0.5s cubic-bezier(0.16, 1, 0.3, 1);
    }

    /* Visible State */
    .hub-popup.visible {
        opacity: 1;
        visibility: visible;
        transform: translateY(0) scale(1);
    }

    .popup-content {
        padding: 24px;
        display: flex;
        flex-direction: column;
        gap: 28px;
    }

    /* --- Search Bar --- */
    .search-section {
        display: flex;
        align-items: center;
        gap: 12px;
        background: rgba(255, 255, 255, 0.5);
        border-radius: 16px;
        padding: 12px 16px;
        border: 1px solid rgba(255, 255, 255, 0.3);
        transition: all 0.3s ease;
    }

    .search-section.focused {
        background: rgba(255, 255, 255, 0.95);
        border-color: #6366f1;
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.15);
    }

    .search-icon {
        font-size: 16px;
        opacity: 0.6;
        transition: opacity 0.3s ease;
    }
    .search-section.focused .search-icon {
        opacity: 1;
    }

    .search-section input {
        border: none;
        background: none;
        outline: none;
        width: 100%;
        font-size: 15px;
        color: #1e293b;
        font-weight: 500;
        font-family: inherit;
    }
    
    .search-section input::placeholder {
        color: #64748b;
    }

    /* --- Sections --- */
    .section {
        display: flex;
        flex-direction: column;
        gap: 14px;
    }

    .section h3 {
        margin: 0;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 1.2px;
        color: #64748b;
        font-weight: 700;
    }

    /* --- Quick Access Grid --- */
    .quick-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
    }

    .quick-btn {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px;
        border: none;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.4);
        cursor: pointer;
        transition: all 0.3s cubic-bezier(0.25, 1, 0.5, 1);
        text-align: left;
    }

    .quick-btn:hover {
        background: rgba(255, 255, 255, 0.9);
        transform: translateY(-2px);
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08);
    }

    .quick-icon {
        font-size: 18px;
    }

    .quick-name {
        font-size: 13px;
        font-weight: 600;
        color: #334155;
    }

    /* --- Recent Searches --- */
    .recent-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .recent-btn {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px;
        border: none;
        background: transparent;
        border-radius: 12px;
        cursor: pointer;
        transition: all 0.2s ease;
        text-align: left;
    }

    .recent-btn:hover {
        background: rgba(255, 255, 255, 0.6);
        transform: translateX(6px);
    }

    .recent-icon {
        font-size: 14px;
        opacity: 0.5;
    }

    .recent-name {
        font-size: 14px;
        font-weight: 500;
        color: #475569;
    }
</style>
