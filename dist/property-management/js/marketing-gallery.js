// Photos in these galleries are public on the marketing website.
function openMarketingPhotoViewer(photos, startIndex, opener) {
    const dialog = document.createElement('dialog');
    dialog.className = 'marketing-photo-viewer';
    dialog.setAttribute('aria-label', 'Website photo viewer');
    const header = document.createElement('div');
    header.className = 'marketing-photo-viewer-header';
    const count = document.createElement('span');
    count.setAttribute('aria-live', 'polite');
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.setAttribute('aria-label', 'Close photo viewer');
    close.addEventListener('click', () => dialog.close());
    header.append(count, close);

    const stage = document.createElement('div');
    stage.className = 'marketing-photo-viewer-stage';
    const previous = document.createElement('button');
    previous.type = 'button';
    previous.textContent = '‹';
    previous.setAttribute('aria-label', 'Previous photo');
    const image = document.createElement('img');
    image.decoding = 'async';
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '›';
    next.setAttribute('aria-label', 'Next photo');
    const message = document.createElement('p');
    message.className = 'marketing-photo-viewer-error';
    message.setAttribute('role', 'status');
    image.addEventListener('load', () => { message.textContent = ''; });
    image.addEventListener('error', () => { message.textContent = 'Unable to load this photo.'; });
    stage.append(previous, image, next);
    dialog.append(header, stage, message);

    let index = startIndex;
    function render() {
        message.textContent = '';
        image.src = photos[index].url;
        image.alt = `Website photo ${index + 1} of ${photos.length}`;
        count.textContent = `${index + 1} / ${photos.length}`;
        previous.disabled = index === 0;
        next.disabled = index === photos.length - 1;
    }
    previous.addEventListener('click', () => { if (index > 0) { index--; render(); } });
    next.addEventListener('click', () => { if (index < photos.length - 1) { index++; render(); } });
    dialog.addEventListener('keydown', event => {
        if (event.key === 'ArrowLeft' && index > 0) { event.preventDefault(); index--; render(); }
        if (event.key === 'ArrowRight' && index < photos.length - 1) { event.preventDefault(); index++; render(); }
    });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
        dialog.remove();
        if (opener.isConnected) opener.focus();
    });
    document.body.appendChild(dialog);
    render();
    dialog.showModal();
    close.focus();
}

async function loadUnitCardPhotos(projectId) {
    const grid = document.getElementById('unitsGrid');
    const isActive = () => grid?.isConnected && state.currentTab === 'units' &&
        !state.portfolioMode && String(state.currentProperty?._id) === String(projectId);
    if (!isActive() || !grid.querySelectorAll('.unit-card-photos').length) return;
    const requestId = `${Date.now()}:${Math.random()}`;
    grid.dataset.unitPhotosRequest = requestId;
    const current = () => isActive() && grid.dataset.unitPhotosRequest === requestId;
    try {
        const response = await managerSessionRequest(`/api/marketing-galleries/${encodeURIComponent(projectId)}`, {});
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Unable to load unit photos.');
        if (!Array.isArray(data.galleries)) throw new Error('Invalid unit photo response.');
        if (!current()) return;
        const parents = new Set(data.galleries.filter(gallery => !gallery.unitId).map(gallery => gallery.listingId));
        const galleries = new Map();
        data.galleries.forEach(gallery => {
            if (gallery.unitId && parents.has(gallery.listingId) && !galleries.has(String(gallery.unitId))) {
                galleries.set(String(gallery.unitId), gallery);
            }
        });
        grid.querySelectorAll('.unit-card-photos').forEach(container => {
            const gallery = galleries.get(container.dataset.unitId);
            const photos = gallery?.photos?.length ? gallery.photos : (gallery?.fallbackPhotos || []);
            container.textContent = '';
            if (!photos.length) {
                container.textContent = 'No unit photos';
                return;
            }
            const label = document.createElement('span');
            label.className = 'unit-card-photos-label';
            label.textContent = `Photos (${photos.length})`;
            const strip = document.createElement('div');
            strip.className = 'unit-card-photo-strip';
            photos.slice(0, 3).forEach((photo, index) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'unit-card-photo';
                button.setAttribute('aria-label', `View unit photo ${index + 1} of ${photos.length}`);
                const image = document.createElement('img');
                image.src = photo.thumbnail || photo.url;
                image.alt = '';
                image.loading = 'lazy';
                image.decoding = 'async';
                image.addEventListener('error', () => { button.textContent = 'Photo unavailable'; });
                button.appendChild(image);
                button.addEventListener('click', () => openMarketingPhotoViewer(photos, index, button));
                strip.appendChild(button);
            });
            if (photos.length > 3) {
                const more = document.createElement('button');
                more.type = 'button';
                more.className = 'unit-card-photo unit-card-photo-more';
                more.textContent = `+${photos.length - 3}`;
                more.setAttribute('aria-label', `View all ${photos.length} unit photos`);
                more.addEventListener('click', () => openMarketingPhotoViewer(photos, 3, more));
                strip.appendChild(more);
            }
            container.append(label, strip);
        });
    } catch (error) {
        if (!current()) return;
        console.error('Unable to load unit photos:', error);
        grid.querySelectorAll('.unit-card-photos').forEach(container => {
            container.textContent = 'Photos unavailable. ';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => loadUnitCardPhotos(projectId));
            container.appendChild(retry);
        });
    }
}

async function loadMarketingGallery(root, projectId, unitId = '', preferredListing = '') {
    if (!root || !projectId) return;
    root.classList.add('marketing-gallery');
    const requestId = `${projectId}:${unitId}:${Date.now()}:${Math.random()}`;
    root.dataset.galleryRequest = requestId;
    root.innerHTML = '<h3>Website photos</h3><p>Loading photos…</p>';
    let galleries;
    let selected = '';
    const current = () => root.isConnected && root.dataset.galleryRequest === requestId;
    const api = `/api/marketing-galleries/${encodeURIComponent(projectId)}`;
    const unitQuery = unitId ? `?unitId=${encodeURIComponent(unitId)}` : '';
    try {
        const response = await managerSessionRequest(api, {});
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Unable to load photos.');
        if (!current()) return;
        galleries = data.galleries;
        const parents = galleries.filter(g => !g.unitId);
        if (!parents.length) {
            root.innerHTML = '';
            root.appendChild(marketingGalleryHeader(root, projectId, unitId));
            const message = document.createElement('p');
            message.textContent = 'This property has no linked website listing.';
            root.appendChild(message);
            return;
        }
        selected = parents.some(parent => parent.listingId === preferredListing)
            ? preferredListing
            : (unitId && galleries.find(g => String(g.unitId) === String(unitId))?.listingId) || parents[0].listingId;

        function draw(keepManageOpen = false, notice = null) {
            if (!current()) return;
            const gallery = galleries.find(g => g.listingId === selected && (unitId ? String(g.unitId) === String(unitId) : !g.unitId));
            const uploadedPhotos = gallery?.photos || [];
            const showingExisting = uploadedPhotos.length === 0;
            const photos = showingExisting ? (gallery?.fallbackPhotos || []) : uploadedPhotos;
            root.innerHTML = '';
            root.appendChild(marketingGalleryHeader(root, projectId, unitId));
            if (parents.length > 1) {
                const label = document.createElement('label');
                label.textContent = 'Website listing ';
                const select = document.createElement('select');
                parents.forEach(parent => {
                    const option = document.createElement('option');
                    option.value = parent.listingId;
                    option.textContent = parent.listingId;
                    select.appendChild(option);
                });
                select.value = selected;
                select.addEventListener('change', () => { selected = select.value; draw(); });
                label.appendChild(select);
                root.appendChild(label);
            }
            if (unitId && !gallery) {
                const message = document.createElement('p');
                message.textContent = 'This unit is not linked to this website listing. Map it before uploading photos.';
                root.appendChild(message);
                return;
            }
            const dropZone = document.createElement('div');
            dropZone.className = 'marketing-gallery-upload';
            const dropHint = document.createElement('p');
            dropHint.textContent = 'Drag and drop photos here.';
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/jpeg,image/png,image/webp,image/gif';
            input.multiple = true;
            input.hidden = true;
            input.setAttribute('aria-label', 'Select website photos');
            const upload = document.createElement('button');
            upload.type = 'button';
            upload.className = 'btn-secondary';
            upload.textContent = 'Upload';
            dropZone.append(dropHint, input, upload);
            root.appendChild(dropZone);
            const status = document.createElement('p');
            status.className = 'marketing-gallery-status';
            status.setAttribute('role', 'status');
            root.appendChild(status);
            if (notice) {
                status.textContent = notice.text;
                if (notice.reload) {
                    const retry = document.createElement('button');
                    retry.type = 'button';
                    retry.textContent = 'Reload photos';
                    retry.addEventListener('click', () => loadMarketingGallery(root, projectId, unitId, selected));
                    status.appendChild(retry);
                }
            } else if (showingExisting) {
                showNotification(photos.length
                    ? 'Showing read-only website photos. Uploads replace them.'
                    : 'No uploaded photos. Website defaults show if available.', 'info', 5000);
            }

            if (photos.length) {
                const preview = document.createElement('div');
                preview.className = 'marketing-gallery-preview';
                preview.dataset.count = String(Math.min(photos.length, 5));
                photos.slice(0, 5).forEach((photo, index) => {
                    const tile = document.createElement('button');
                    tile.type = 'button';
                    tile.className = 'marketing-gallery-tile';
                    tile.setAttribute('aria-label', `View photo ${index + 1} of ${photos.length}`);
                    const img = document.createElement('img');
                    img.src = photo.thumbnail || photo.url;
                    img.alt = '';
                    img.loading = 'lazy';
                    img.decoding = 'async';
                    tile.appendChild(img);
                    tile.addEventListener('click', () => openMarketingPhotoViewer(photos, index, tile));
                    preview.appendChild(tile);
                });
                const viewAll = document.createElement('button');
                viewAll.type = 'button';
                viewAll.className = 'marketing-gallery-view-all';
                viewAll.textContent = `View all ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`;
                viewAll.addEventListener('click', () => openMarketingPhotoViewer(photos, 0, viewAll));
                preview.appendChild(viewAll);
                root.appendChild(preview);
            }

            function showError(error, controls) {
                status.textContent = `${error.message} `;
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.textContent = 'Reload photos';
                retry.addEventListener('click', () => loadMarketingGallery(root, projectId, unitId, selected));
                status.appendChild(retry);
                controls.forEach(control => { control.disabled = false; });
            }

            async function change(method, body, photoId = '') {
                const url = `${api}/${encodeURIComponent(selected)}/photos${photoId ? `/${encodeURIComponent(photoId)}` : ''}${unitQuery}`;
                const options = { method };
                if (body instanceof FormData) options.body = body;
                else if (body) { options.headers = { 'Content-Type': 'application/json' }; options.body = JSON.stringify(body); }
                const response = await managerSessionRequest(url, options);
                const result = await response.json();
                if (!response.ok) throw new Error(result.message || result.error || 'Unable to save photos.');
                const index = galleries.findIndex(g => g.listingId === selected && (unitId ? String(g.unitId) === String(unitId) : !g.unitId));
                if (index < 0) galleries.push(result.gallery);
                else galleries[index] = { ...result.gallery, fallbackPhotos: galleries[index].fallbackPhotos };
            }
            function button(text, label, action) {
                const el = document.createElement('button');
                el.type = 'button'; el.textContent = text; el.setAttribute('aria-label', label);
                el.addEventListener('click', async () => {
                    const controls = root.querySelectorAll('button, input, select');
                    controls.forEach(control => { control.disabled = true; });
                    status.textContent = 'Saving…';
                    try { await action(); draw(true); }
                    catch (error) { showError(error, controls); }
                    finally { if (unitId) loadUnitCardPhotos(projectId); }
                });
                return el;
            }
            let savingOrder = false;
            if (!showingExisting) {
                const details = document.createElement('details');
                details.className = 'marketing-gallery-manage';
                details.open = keepManageOpen;
                const summary = document.createElement('summary');
                summary.textContent = `Manage uploaded photos (${photos.length})`;
                const hint = document.createElement('p');
                hint.className = 'marketing-gallery-reorder-hint';
                hint.textContent = 'Drag photos to rearrange them. The first photo is the cover. You can also focus a photo and use the arrow keys.';
                const grid = document.createElement('div');
                grid.className = 'marketing-gallery-manage-grid';
                details.append(summary, hint, grid);
                root.appendChild(details);
                let dragging = null;
                const cards = [];
                const labels = [];

                function showOrder(order) {
                    order.forEach((card, position) => {
                        grid.appendChild(card);
                        labels[cards.indexOf(card)].textContent = position === 0 ? 'Cover photo' : `Photo ${position + 1}`;
                    });
                }

                function movedPhotoIds(from, to) {
                    const ids = photos.map(item => String(item._id));
                    const [id] = ids.splice(from, 1);
                    ids.splice(to, 0, id);
                    return ids;
                }

                async function reorder(from, to, restoreFocus = false) {
                    if (savingOrder || from === to || to < 0 || to >= photos.length) return;
                    savingOrder = true;
                    const controls = root.querySelectorAll('button, input, select');
                    controls.forEach(control => { control.disabled = true; });
                    status.textContent = 'Saving…';
                    try {
                        await change('PUT', { photoIds: movedPhotoIds(from, to), revision: gallery.revision });
                        if (!current()) return;
                        draw(true, { text: `Photo moved to position ${to + 1} of ${photos.length}.` });
                        if (restoreFocus) root.querySelectorAll('.marketing-gallery-photo-handle')[to]?.focus();
                    } catch (error) {
                        if (current()) {
                            showOrder(cards);
                            showError(error, controls);
                            if (restoreFocus) root.querySelectorAll('.marketing-gallery-photo-handle')[from]?.focus();
                        }
                    } finally {
                        savingOrder = false;
                        if (unitId) loadUnitCardPhotos(projectId);
                    }
                }

                function clearDrag(restore = true) {
                    if (!dragging) return;
                    cards[dragging.from].classList.remove('is-dragging');
                    dragging.ghost?.remove();
                    if (restore && dragging.started) showOrder(cards);
                    dragging = null;
                }

                grid.addEventListener('pointermove', event => {
                    if (!dragging || dragging.pointerId !== event.pointerId) return;
                    if (!dragging.started) {
                        if (Math.hypot(event.clientX - dragging.x, event.clientY - dragging.y) < 5) return;
                        dragging.started = true;
                        cards[dragging.from].classList.add('is-dragging');
                        const ghost = document.createElement('img');
                        ghost.className = 'marketing-gallery-drag-preview';
                        ghost.src = photos[dragging.from].thumbnail || photos[dragging.from].url;
                        ghost.alt = '';
                        ghost.setAttribute('aria-hidden', 'true');
                        document.body.appendChild(ghost);
                        dragging.ghost = ghost;
                    }
                    dragging.ghost.style.left = `${event.clientX}px`;
                    dragging.ghost.style.top = `${event.clientY}px`;
                    const targetCard = document.elementFromPoint(event.clientX, event.clientY)?.closest('.marketing-gallery-card');
                    const target = dragging.order.indexOf(targetCard);
                    dragging.valid = target >= 0;
                    if (target < 0) return;
                    const from = dragging.order.indexOf(cards[dragging.from]);
                    if (from !== target) {
                        dragging.order.splice(from, 1);
                        dragging.order.splice(target, 0, cards[dragging.from]);
                        showOrder(dragging.order);
                    }
                });
                grid.addEventListener('pointerup', async event => {
                    if (!dragging || dragging.pointerId !== event.pointerId) return;
                    const from = dragging.from;
                    const to = dragging.order.indexOf(cards[from]);
                    const save = dragging.started && dragging.valid && from !== to;
                    clearDrag(!save);
                    if (save) await reorder(from, to, true);
                });
                grid.addEventListener('pointercancel', event => {
                    if (dragging?.pointerId === event.pointerId) clearDrag();
                });
                grid.addEventListener('lostpointercapture', event => {
                    if (dragging?.pointerId === event.pointerId) clearDrag();
                });

                photos.forEach((photo, index) => {
                    const card = document.createElement('div');
                    card.className = 'marketing-gallery-card';
                    cards.push(card);
                    const img = document.createElement('img');
                    img.src = photo.thumbnail || photo.url; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
                    img.draggable = false;
                    const handle = document.createElement('button');
                    handle.type = 'button';
                    handle.className = 'marketing-gallery-photo-handle';
                    handle.setAttribute('aria-label', `Reorder photo ${index + 1} of ${photos.length}`);
                    handle.appendChild(img);
                    handle.addEventListener('pointerdown', event => {
                        if (savingOrder || dragging || event.button !== 0 || photos.length < 2) return;
                        event.preventDefault();
                        handle.focus();
                        dragging = { pointerId: event.pointerId, from: index, x: event.clientX, y: event.clientY, order: [...cards], started: false, valid: false, ghost: null };
                        grid.setPointerCapture(event.pointerId);
                    });
                    handle.addEventListener('keydown', async event => {
                        const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
                        if (!direction || dragging) return;
                        event.preventDefault();
                        await reorder(index, index + direction, true);
                    });
                    card.appendChild(handle);
                    const label = document.createElement('strong');
                    label.textContent = index === 0 ? 'Cover photo' : `Photo ${index + 1}`;
                    labels.push(label);
                    card.appendChild(label);
                    const actions = document.createElement('div');
                    actions.className = 'marketing-gallery-card-actions';
                    if (index > 0) {
                        actions.appendChild(button('Cover', `Make photo ${index + 1} the cover`, async () => {
                            await change('PUT', { photoIds: movedPhotoIds(index, 0), revision: gallery.revision });
                        }));
                    }
                    actions.appendChild(button('Remove', `Remove photo ${index + 1}`, async () => {
                        if (!window.confirm('Remove this photo from this gallery? Other galleries will not be changed. If the gallery becomes empty, the website will show its existing photos.')) return;
                        await change('DELETE', null, String(photo._id));
                    }));
                    card.appendChild(actions);
                    grid.appendChild(card);
                });
            }
            let uploading = false;
            async function uploadPhotos(files) {
                if (uploading || savingOrder) return;
                if (!files.length) {
                    status.textContent = 'Select or drop JPEG, PNG, WebP or GIF photos to upload.';
                    return;
                }
                uploading = true;
                const controls = root.querySelectorAll('button, input, select');
                controls.forEach(control => { control.disabled = true; });
                let completed = 0;
                try {
                    for (const file of files) {
                        if (!current()) return;
                        status.textContent = `Uploading photo ${completed + 1} of ${files.length}…`;
                        const data = new FormData();
                        data.append('photo', file);
                        await change('POST', data);
                        completed++;
                    }
                    if (current()) draw(false, { text: `${completed} ${completed === 1 ? 'photo' : 'photos'} uploaded.` });
                } catch (error) {
                    if (current()) draw(false, {
                        text: `${completed} of ${files.length} photos confirmed. Could not upload "${files[completed].name}": ${error.message} Reload photos before retrying; the failed photo may already have been saved. `,
                        reload: true
                    });
                } finally {
                    uploading = false;
                    if (unitId) loadUnitCardPhotos(projectId);
                }
            }
            upload.addEventListener('click', () => input.click());
            input.addEventListener('change', async () => {
                if (input.files.length) await uploadPhotos(Array.from(input.files));
            });
            dropZone.addEventListener('dragover', event => {
                event.preventDefault();
                if (!uploading) dropZone.classList.add('is-dragover');
            });
            dropZone.addEventListener('dragleave', event => {
                if (!event.relatedTarget || !dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-dragover');
            });
            dropZone.addEventListener('drop', async event => {
                event.preventDefault();
                dropZone.classList.remove('is-dragover');
                await uploadPhotos(Array.from(event.dataTransfer?.files || []));
            });
        }
        draw();
    } catch (error) {
        if (current()) {
            root.innerHTML = '<h3>Website photos</h3>';
            const message = document.createElement('p');
            message.setAttribute('role', 'alert');
            message.textContent = error.message;
            root.appendChild(message);
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => loadMarketingGallery(root, projectId, unitId, selected || preferredListing));
            root.appendChild(retry);
        }
    }
}

function marketingGalleryHeader(root, projectId, unitId) {
    const header = document.createElement('div');
    header.className = 'marketing-gallery-header';
    const title = document.createElement('h3');
    title.textContent = 'Website photos';
    header.append(title, marketingMappingButton(root, projectId, unitId));
    return header;
}

function marketingMappingButton(root, projectId, unitId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-secondary';
    button.textContent = 'Map website listing';
    button.addEventListener('click', () => openMarketingMapping(root, projectId, unitId));
    return button;
}

async function openMarketingMapping(root, projectId, unitId = '') {
    const requestId = `${projectId}:mapping:${Date.now()}:${Math.random()}`;
    root.dataset.galleryRequest = requestId;
    const current = () => root.isConnected && root.dataset.galleryRequest === requestId;
    root.innerHTML = '<h3>Map website listing</h3><p>Loading listings…</p>';
    const base = `/api/marketing-galleries/${encodeURIComponent(projectId)}`;
    try {
        const response = await managerSessionRequest(`${base}/mapping-options`, {});
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Unable to load website listings.');
        if (!current()) return;
        root.innerHTML = '<h3>Map website listing</h3><p>Review the suggested address and unit matches, or select them manually. Existing website photos stay in place; only new uploads are stored in the gallery.</p>';
        const address = data.property.address || {};
        const property = document.createElement('p');
        property.textContent = `Management property: ${data.property.name || ''} — ${[address.addressLine1 || address.line1, address.addressLine2 || address.line2, address.city, address.state, address.zip].filter(Boolean).join(', ')}`;
        root.appendChild(property);
        const form = document.createElement('form');
        const listingLabel = document.createElement('label');
        listingLabel.textContent = 'Website listing ';
        const select = document.createElement('select');
        select.required = true;
        select.setAttribute('aria-label', 'Website listing');
        const blank = document.createElement('option');
        blank.value = ''; blank.textContent = 'Select a website listing';
        select.appendChild(blank);
        data.listings.forEach(listing => {
            const option = document.createElement('option');
            option.value = listing.id;
            option.textContent = `${listing.name} — ${listing.address}${listing.suggested ? ' (address match)' : ''}${listing.linked ? ' (already linked)' : ''}${listing.unavailable ? ' (linked elsewhere)' : ''}`;
            option.disabled = listing.unavailable;
            select.appendChild(option);
        });
        const suggested = data.listings.filter(listing => listing.suggested && !listing.unavailable);
        if (suggested.length === 1) select.value = suggested[0].id;
        listingLabel.appendChild(select);
        form.appendChild(listingLabel);
        const unitFields = document.createElement('div');
        form.appendChild(unitFields);
        const status = document.createElement('p');
        status.setAttribute('role', 'status');
        form.appendChild(status);
        const save = document.createElement('button');
        save.type = 'submit'; save.className = 'btn-secondary'; save.textContent = 'Save mapping';
        form.appendChild(save);
        const cancel = document.createElement('button');
        cancel.type = 'button'; cancel.className = 'btn-secondary'; cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => loadMarketingGallery(root, projectId, unitId));
        form.appendChild(cancel);
        root.appendChild(form);
        let fields = [];
        function showUnits() {
            unitFields.innerHTML = '';
            fields = [];
            const listing = data.listings.find(item => item.id === select.value);
            if (!listing) return;
            const description = document.createElement('p');
            description.textContent = 'Match website units to management units. Unmatched units can be linked later; existing links cannot be changed here.';
            unitFields.appendChild(description);
            listing.labels.forEach(label => {
                const wrapper = document.createElement('label');
                wrapper.style.display = 'block';
                wrapper.textContent = `Website ${label === 'home' ? 'home' : `unit ${label}`} `;
                const field = document.createElement('select');
                field.setAttribute('aria-label', `Management unit for ${label}`);
                const empty = document.createElement('option');
                empty.value = ''; empty.textContent = 'Not linked';
                field.appendChild(empty);
                data.units.forEach(unit => {
                    const option = document.createElement('option');
                    option.value = unit.id; option.textContent = `Unit ${unit.number}`;
                    field.appendChild(option);
                });
                const existing = listing.existingUnits[label];
                if (existing && !data.units.some(unit => unit.id === existing)) {
                    const missing = document.createElement('option');
                    missing.value = existing; missing.textContent = 'Previously linked unit no longer exists';
                    field.appendChild(missing);
                }
                field.value = existing || listing.suggestedUnits[label] || '';
                if (existing) field.disabled = true;
                wrapper.appendChild(field);
                unitFields.appendChild(wrapper);
                fields.push([label, field, existing]);
            });
        }
        select.addEventListener('change', showUnits);
        showUnits();
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (!select.value) return;
            const units = Object.fromEntries(fields.filter(([, , existing]) => !existing).map(([label, field]) => [label, field.value]));
            const controls = Array.from(form.querySelectorAll('button, select'));
            const previouslyDisabled = controls.map(control => control.disabled);
            controls.forEach(control => { control.disabled = true; });
            status.textContent = 'Saving mapping…';
            try {
                const result = await managerSessionRequest(`${base}/mapping`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ listingId: select.value, units })
                });
                const payload = await result.json();
                if (!result.ok) throw new Error(payload.message || payload.error || 'Unable to save mapping.');
                if (current()) await loadMarketingGallery(root, projectId, unitId);
            } catch (error) {
                if (current()) {
                    status.textContent = error.message;
                    controls.forEach((control, index) => { control.disabled = previouslyDisabled[index]; });
                }
            } finally {
                loadUnitCardPhotos(projectId);
            }
        });
    } catch (error) {
        if (!current()) return;
        root.innerHTML = '<h3>Map website listing</h3>';
        const message = document.createElement('p');
        message.setAttribute('role', 'alert'); message.textContent = error.message;
        root.appendChild(message);
        const back = document.createElement('button');
        back.type = 'button'; back.textContent = 'Back to photos';
        back.addEventListener('click', () => loadMarketingGallery(root, projectId, unitId));
        root.appendChild(back);
    }
}
