class WeatherApp {
    constructor() {
        this.currentLocation = {
            city: 'Goiânia',
            state: 'GO',
            latitude: -16.6799,
            longitude: -49.255
        };
        this.hourlyData = [];
        this.forecastData = [];
        this.extendedForecastData = [];
        this.userPreferences = this.loadPreferences();
        this.searchHistory = this.loadSearchHistory();
        this.isOnline = navigator.onLine;
        this.currentWeatherData = null;
        this.forceRefresh = false;
        this.deferredPrompt = null;
        this.init();
    }

    init() {
        this.applyTheme();
        this.syncPreferenceControls();
        this.setupEventListeners();
        this.setupPeriodicUpdates();
        this.setupPWA();
        this.getGeolocation();
        this.updateTime();
        this.updateSearchHistory();
        this.checkOnlineStatus();
        this.renderIcons();
        setInterval(() => this.updateTime(), 60000);
    }

    renderIcons() {
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    syncPreferenceControls() {
        const unitToggle = document.getElementById('unitToggle');
        const rainToggle = document.getElementById('rainAlertsToggle');
        const heatToggle = document.getElementById('heatAlertsToggle');
        const careToggle = document.getElementById('careAlertsToggle');
        const notifToggle = document.getElementById('browserNotificationsToggle');

        if (unitToggle) unitToggle.checked = this.userPreferences.unit === 'fahrenheit';
        if (rainToggle) rainToggle.checked = this.userPreferences.rainAlerts;
        if (heatToggle) heatToggle.checked = this.userPreferences.heatAlerts;
        if (careToggle) careToggle.checked = this.userPreferences.careAlerts;
        if (notifToggle) {
            notifToggle.checked =
                this.userPreferences.browserNotifications &&
                'Notification' in window &&
                Notification.permission === 'granted';
        }
    }

    setupEventListeners() {
        const cityInput = document.getElementById('cityInput');
        cityInput.addEventListener('input', (e) => this.handleSearchInput(e));
        cityInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.performSearch(e.target.value.trim());
            }
        });

        document.getElementById('settingsBtn').addEventListener('click', () => this.toggleSettings());
        document.getElementById('themeToggle').addEventListener('change', (e) => this.toggleTheme(e));
        document.getElementById('unitToggle').addEventListener('change', (e) => this.toggleUnit(e));
        document.getElementById('rainAlertsToggle').addEventListener('change', (e) => this.updateAlertPreference('rain', e.target.checked));
        document.getElementById('heatAlertsToggle').addEventListener('change', (e) => this.updateAlertPreference('heat', e.target.checked));

        const careToggle = document.getElementById('careAlertsToggle');
        if (careToggle) {
            careToggle.addEventListener('change', (e) => this.updateAlertPreference('care', e.target.checked));
        }

        const notifToggle = document.getElementById('browserNotificationsToggle');
        if (notifToggle) {
            notifToggle.addEventListener('change', (e) => this.toggleBrowserNotifications(e));
        }

        document.querySelectorAll('.tab').forEach(tab => {
            tab.addEventListener('click', (e) => {
                document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                e.target.classList.add('active');
                this.updateChart(e.target.dataset.tab);
            });
        });

        window.addEventListener('resize', () => {
            const activeTab = document.querySelector('.tab.active')?.dataset.tab;
            if (activeTab && activeTab !== '14dias') {
                this.updateChart(activeTab);
            }
        });

        window.addEventListener('online', () => this.handleOnlineStatus(true));
        window.addEventListener('offline', () => this.handleOnlineStatus(false));

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.search-container')) {
                this.hideSuggestions();
            }
        });
    }

    setupPWA() {
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('/sw.js')
                    .then((registration) => console.log('SW registered: ', registration))
                    .catch((err) => console.log('SW registration failed: ', err));
            });
        }

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            this.deferredPrompt = e;
            this.showInstallButton();
        });

        document.getElementById('installBtn').addEventListener('click', () => this.installPWA());

        window.addEventListener('appinstalled', () => {
            this.hideInstallButton();
        });
    }

    showInstallButton() {
        document.getElementById('installBtn').style.display = 'inline-flex';
    }

    hideInstallButton() {
        document.getElementById('installBtn').style.display = 'none';
    }

    async installPWA() {
        if (this.deferredPrompt) {
            this.deferredPrompt.prompt();
            await this.deferredPrompt.userChoice;
            this.deferredPrompt = null;
            this.hideInstallButton();
        }
    }

    async toggleBrowserNotifications(e) {
        if (!('Notification' in window)) {
            e.target.checked = false;
            this.showError('Seu navegador não suporta notificações.', 'warning');
            return;
        }

        if (e.target.checked) {
            const permission = await Notification.requestPermission();
            if (permission === 'granted') {
                this.userPreferences.browserNotifications = true;
                this.savePreferences();
                new Notification('Clima - Alertas Ativados', {
                    body: 'Você receberá avisos automáticos sobre mudanças climáticas e cuidados.',
                    icon: 'icons/icon-128x128.png'
                });
            } else {
                e.target.checked = false;
                this.userPreferences.browserNotifications = false;
                this.savePreferences();
                this.showError('Permissão de notificação negada no navegador.', 'warning');
            }
        } else {
            this.userPreferences.browserNotifications = false;
            this.savePreferences();
        }
    }

    async handleSearchInput(e) {
        const query = e.target.value.trim();
        if (query.length < 2) {
            this.hideSuggestions();
            return;
        }

        try {
            const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=pt&format=json`);
            const data = await response.json();

            if (data.results && data.results.length > 0) {
                this.showSuggestions(data.results);
            } else {
                this.hideSuggestions();
            }
        } catch (error) {
            console.warn('Erro ao buscar sugestões:', error);
            this.hideSuggestions();
        }
    }

    showSuggestions(results) {
        const container = document.getElementById('searchSuggestions');
        container.innerHTML = results.map(city =>
            `<div class="suggestion-item" data-lat="${city.latitude}" data-lon="${city.longitude}">
                ${city.name}${city.admin1 ? ', ' + city.admin1 : ''}
            </div>`
        ).join('');

        container.style.display = 'block';

        container.querySelectorAll('.suggestion-item').forEach(item => {
            item.addEventListener('click', () => {
                this.currentLocation = {
                    city: item.textContent.split(',')[0].trim(),
                    state: item.textContent.split(',')[1]?.trim() || '',
                    latitude: parseFloat(item.dataset.lat),
                    longitude: parseFloat(item.dataset.lon)
                };
                document.getElementById('cityInput').value = '';
                this.hideSuggestions();
                this.addToSearchHistory(this.currentLocation.city);
                this.loadWeatherData();
            });
        });
    }

    hideSuggestions() {
        document.getElementById('searchSuggestions').style.display = 'none';
    }

    async performSearch(cityName) {
        if (!cityName) return;

        this.showLoading(`Buscando ${cityName}...`);

        try {
            const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=pt&format=json`);
            const data = await response.json();

            if (data.results && data.results.length > 0) {
                const location = data.results[0];
                this.currentLocation = {
                    city: location.name,
                    state: location.admin1 || '',
                    latitude: location.latitude,
                    longitude: location.longitude
                };

                this.addToSearchHistory(location.name);
                this.loadWeatherData();
            } else {
                this.hideLoading();
                this.showError('Cidade não encontrada');
            }
        } catch (error) {
            this.hideLoading();
            this.showError('Erro ao buscar cidade');
        }
    }

    async getGeolocation() {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                async (position) => {
                    this.currentLocation.latitude = position.coords.latitude;
                    this.currentLocation.longitude = position.coords.longitude;

                    try {
                        const locationName = await this.getLocationName(this.currentLocation.latitude, this.currentLocation.longitude);
                        if (locationName) {
                            this.currentLocation.city = locationName;
                        }
                    } catch (error) {
                        console.warn('Não foi possível identificar a cidade automaticamente.');
                    }

                    this.loadWeatherData();
                },
                () => {
                    this.loadWeatherData();
                },
                { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
            );
        } else {
            this.loadWeatherData();
        }
    }

    async getLocationName(lat, lon) {
        try {
            const response = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=pt`);
            const data = await response.json();
            return data.city || data.locality || 'Localização desconhecida';
        } catch (error) {
            return 'Localização atual';
        }
    }

    async loadWeatherData() {
        this.showLoading('Carregando dados meteorológicos...');

        const cacheKey = `${this.currentLocation.latitude},${this.currentLocation.longitude}`;
        const cachedData = this.getCachedData(cacheKey);

        if (cachedData && !this.forceRefresh) {
            this.currentWeatherData = cachedData;
            this.processWeatherData(cachedData);
            this.hideLoading();
            return;
        }

        try {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${this.currentLocation.latitude}&longitude=${this.currentLocation.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code,relative_humidity_2m,wind_speed_10m,uv_index&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset,uv_index_max&timezone=auto&forecast_days=14`;

            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            const data = await response.json();

            this.setCachedData(cacheKey, data);
            this.currentWeatherData = data;
            this.processWeatherData(data);
            this.hideLoading();
            this.forceRefresh = false;
        } catch (error) {
            console.error('Erro ao carregar dados:', error);
            this.showError('Erro ao carregar dados meteorológicos. Verifique sua conexão.');
            this.hideLoading();
        }
    }

    processWeatherData(data) {
        if (!data || !data.current) {
            this.showError('Dados meteorológicos inválidos recebidos.');
            return;
        }

        this.applyWeatherBackground(data.current.weather_code, data.current.is_day);
        this.updateCurrentWeather(data.current, data.hourly, data.daily);
        this.processHourlyData(data.hourly);
        this.processDailyData(data.daily);
        this.processExtendedForecast(data.daily);

        const activeTab = document.querySelector('.tab.active')?.dataset.tab || 'temperatura';
        this.updateChart(activeTab);
        this.updateAlerts(data.current, data.hourly, data.daily);
        document.getElementById('locationName').textContent = this.currentLocation.city;
        this.renderIcons();
    }

    applyWeatherBackground(weatherCode, isDay) {
        const code = Number(weatherCode);
        const day = Number(isDay) === 1;
        let weatherTheme = day ? 'clear-day' : 'clear-night';

        if (code === 0 || code === 1) {
            weatherTheme = day ? 'clear-day' : 'clear-night';
        } else if (code === 2 || code === 3) {
            weatherTheme = day ? 'cloudy-day' : 'cloudy-night';
        } else if (code === 45 || code === 48) {
            weatherTheme = 'fog';
        } else if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
            weatherTheme = day ? 'rain-day' : 'rain-night';
        } else if ([71, 73, 75, 77, 85, 86].includes(code)) {
            weatherTheme = 'snow';
        } else if ([95, 96, 99].includes(code)) {
            weatherTheme = 'storm';
        }

        document.body.setAttribute('data-weather', weatherTheme);
    }

    formatTemp(celsius) {
        const value = this.userPreferences.unit === 'fahrenheit' ? (celsius * 9 / 5) + 32 : celsius;
        return Math.round(value);
    }

    getUvLabel(uv) {
        if (uv < 3) return 'Baixo';
        if (uv < 6) return 'Moderado';
        if (uv < 8) return 'Alto';
        if (uv < 11) return 'Muito alto';
        return 'Extremo';
    }

    updateCurrentWeather(current, hourly, daily) {
        const currentHour = new Date().getHours();
        const iconName = this.getWeatherIconName(current.weather_code, current.is_day);

        document.getElementById('currentTemp').textContent = `${this.formatTemp(current.temperature_2m)}°`;
        document.getElementById('feelsLike').textContent = `Sensação ${this.formatTemp(current.apparent_temperature)}°`;
        document.getElementById('currentIcon').innerHTML = `<i data-lucide="${iconName}"></i>`;
        document.getElementById('condition').textContent = this.getConditionText(current.weather_code);
        document.getElementById('windSpeed').textContent = `${Math.round(current.wind_speed_10m)} km/h`;
        document.getElementById('humidity').textContent = `${Math.round(current.relative_humidity_2m)}%`;

        const rainProb = hourly?.precipitation_probability?.[currentHour] ?? hourly?.precipitation_probability?.[0] ?? 0;
        document.getElementById('rainChance').textContent = `${rainProb}%`;

        const uvValue = hourly?.uv_index?.[currentHour] ?? daily?.uv_index_max?.[0];
        if (uvValue !== undefined && uvValue !== null) {
            const roundedUv = Math.round(uvValue);
            document.getElementById('uvIndex').textContent = `${roundedUv} (${this.getUvLabel(uvValue)})`;
        } else {
            document.getElementById('uvIndex').textContent = '--';
        }

        const sunrise = daily?.sunrise?.[0]?.split('T')[1] || '--:--';
        const sunset = daily?.sunset?.[0]?.split('T')[1] || '--:--';
        document.getElementById('sunriseTime').textContent = sunrise;
        document.getElementById('sunsetTime').textContent = sunset;
    }

    processHourlyData(hourly) {
        this.hourlyData = [];
        if (!hourly || !hourly.time) return;

        const currentHour = new Date().getHours();

        for (let i = 0; i < 8; i++) {
            const hourIndex = currentHour + i;
            if (hourIndex < hourly.time.length) {
                this.hourlyData.push({
                    time: (currentHour + i) % 24,
                    temp: hourly.temperature_2m[hourIndex],
                    rain: hourly.precipitation_probability[hourIndex] || 0,
                    wind: hourly.wind_speed_10m?.[hourIndex] || 0
                });
            }
        }
    }

    processDailyData(daily) {
        this.forecastData = [];
        if (!daily || !daily.time) return;

        const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

        for (let i = 0; i < Math.min(7, daily.time.length); i++) {
            const dateObj = new Date(daily.time[i] + 'T12:00:00');
            const dayName = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : dayNames[dateObj.getDay()];
            const dateFormatted = `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`;

            this.forecastData.push({
                day: `${dayName} (${dateFormatted})`,
                icon: this.getWeatherIconName(daily.weather_code[i], 1),
                high: this.formatTemp(daily.temperature_2m_max[i]),
                low: this.formatTemp(daily.temperature_2m_min[i])
            });
        }

        this.updateForecast();
    }

    processExtendedForecast(dailyData) {
        this.extendedForecastData = [];
        if (!dailyData || !dailyData.time) return;

        const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

        for (let i = 0; i < Math.min(14, dailyData.time.length); i++) {
            const dateObj = new Date(dailyData.time[i] + 'T12:00:00');
            const dayName = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : dayNames[dateObj.getDay()];
            const dateFormatted = `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`;

            this.extendedForecastData.push({
                day: `${dayName} (${dateFormatted})`,
                icon: this.getWeatherIconName(dailyData.weather_code[i], 1),
                high: this.formatTemp(dailyData.temperature_2m_max[i]),
                low: this.formatTemp(dailyData.temperature_2m_min[i]),
                rain: dailyData.precipitation_probability_max[i] || 0
            });
        }
    }

    updateChart(type) {
        if (type === '14dias') {
            document.getElementById('hourlyChart').style.display = 'none';
            document.getElementById('extendedForecast').style.display = 'grid';
            this.renderExtendedForecast();
            return;
        } else {
            document.getElementById('hourlyChart').style.display = 'block';
            document.getElementById('extendedForecast').style.display = 'none';
        }

        const svg = document.getElementById('temperatureChart');
        const timeLabels = document.getElementById('timeLabels');

        if (!this.hourlyData.length) {
            this.createMockChart(svg, timeLabels, type);
            return;
        }

        let dataPoints = [];
        let unit = '';
        let strokeColor = '#38bdf8';

        switch (type) {
            case 'temperatura':
                dataPoints = this.hourlyData.map(d =>
                    this.userPreferences.unit === 'fahrenheit' ? (d.temp * 9 / 5) + 32 : d.temp
                );
                unit = '°';
                strokeColor = '#f59e0b';
                break;
            case 'chuva':
                dataPoints = this.hourlyData.map(d => d.rain);
                unit = '%';
                strokeColor = '#38bdf8';
                break;
            case 'vento':
                dataPoints = this.hourlyData.map(d => d.wind);
                unit = ' km/h';
                strokeColor = '#34d399';
                break;
        }

        const labels = this.hourlyData.map(d => `${d.time.toString().padStart(2, '0')}:00`);
        this.renderSmoothSVG(svg, timeLabels, dataPoints, labels, unit, strokeColor);
    }

    createMockChart(svg, timeLabels, type) {
        const mockMap = {
            temperatura: { data: [22, 24, 26, 28, 26, 24, 22, 20], unit: '°', color: '#f59e0b' },
            chuva: { data: [10, 20, 30, 40, 30, 20, 10, 5], unit: '%', color: '#38bdf8' },
            vento: { data: [5, 8, 12, 15, 12, 8, 5, 3], unit: ' km/h', color: '#34d399' }
        };
        const { data, unit, color } = mockMap[type] || mockMap.temperatura;
        const labels = Array.from({ length: 8 }, (_, i) => `${(i * 3).toString().padStart(2, '0')}:00`);
        this.renderSmoothSVG(svg, timeLabels, data, labels, unit, color);
    }

    renderSmoothSVG(svg, timeLabels, dataPoints, labels, unit, strokeColor) {
        svg.innerHTML = '';
        timeLabels.innerHTML = '';

        const width = svg.clientWidth || 700;
        const height = 110;
        const padX = 28;
        const padTop = 28;
        const padBottom = 16;

        const maxVal = Math.max(...dataPoints);
        const minVal = Math.min(...dataPoints);
        const range = maxVal - minVal || 1;
        const stepX = (width - padX * 2) / (dataPoints.length - 1);

        const points = dataPoints.map((value, index) => ({
            x: padX + index * stepX,
            y: height - padBottom - ((value - minVal) / range) * (height - padTop - padBottom),
            value
        }));

        const ns = 'http://www.w3.org/2000/svg';

        const defs = document.createElementNS(ns, 'defs');
        const gradient = document.createElementNS(ns, 'linearGradient');
        gradient.setAttribute('id', 'chartAreaGradient');
        gradient.setAttribute('x1', '0');
        gradient.setAttribute('y1', '0');
        gradient.setAttribute('x2', '0');
        gradient.setAttribute('y2', '1');

        const stop1 = document.createElementNS(ns, 'stop');
        stop1.setAttribute('offset', '0%');
        stop1.setAttribute('stop-color', strokeColor);
        stop1.setAttribute('stop-opacity', '0.32');

        const stop2 = document.createElementNS(ns, 'stop');
        stop2.setAttribute('offset', '100%');
        stop2.setAttribute('stop-color', strokeColor);
        stop2.setAttribute('stop-opacity', '0.0');

        gradient.appendChild(stop1);
        gradient.appendChild(stop2);
        defs.appendChild(gradient);
        svg.appendChild(defs);

        let linePath = `M ${points[0].x} ${points[0].y}`;
        for (let i = 0; i < points.length - 1; i++) {
            const p0 = points[i];
            const p1 = points[i + 1];
            const cx = (p0.x + p1.x) / 2;
            linePath += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
        }

        const areaPath = `${linePath} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;
        const area = document.createElementNS(ns, 'path');
        area.setAttribute('d', areaPath);
        area.setAttribute('fill', 'url(#chartAreaGradient)');
        svg.appendChild(area);

        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', linePath);
        path.setAttribute('stroke', strokeColor);
        path.setAttribute('stroke-width', '2.5');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('fill', 'none');
        svg.appendChild(path);

        points.forEach(p => {
            const circle = document.createElementNS(ns, 'circle');
            circle.setAttribute('cx', p.x);
            circle.setAttribute('cy', p.y);
            circle.setAttribute('r', '4');
            circle.setAttribute('fill', strokeColor);
            circle.setAttribute('stroke', 'var(--surface-strong)');
            circle.setAttribute('stroke-width', '2');
            svg.appendChild(circle);

            const text = document.createElementNS(ns, 'text');
            text.setAttribute('x', p.x);
            text.setAttribute('y', p.y - 12);
            text.setAttribute('text-anchor', 'middle');
            text.setAttribute('fill', 'var(--text-primary)');
            text.setAttribute('font-size', '12');
            text.setAttribute('font-weight', '600');
            text.textContent = Math.round(p.value) + unit;
            svg.appendChild(text);
        });

        labels.forEach(label => {
            const div = document.createElement('div');
            div.textContent = label;
            timeLabels.appendChild(div);
        });
    }

    renderExtendedForecast() {
        const container = document.getElementById('extendedForecast');
        container.innerHTML = '';

        if (!this.extendedForecastData.length) {
            this.createMockExtendedForecast(container);
            return;
        }

        this.extendedForecastData.forEach(day => {
            const item = document.createElement('div');
            item.className = 'extended-item';
            item.innerHTML = `
                <div class="day">${day.day}</div>
                <div class="forecast-icon"><i data-lucide="${day.icon}"></i></div>
                <div class="temps">
                    <span class="temp-high">${day.high}°</span>
                    <span class="temp-low">${day.low}°</span>
                </div>
                <div class="rain-prob">
                    <i data-lucide="droplets"></i>
                    <span>${day.rain}%</span>
                </div>
            `;
            container.appendChild(item);
        });

        this.renderIcons();
    }

    createMockExtendedForecast(container) {
        const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
        const icons = ['sun', 'cloud-sun', 'cloud', 'cloud-drizzle', 'cloud-rain', 'cloud-lightning'];

        for (let i = 0; i < 14; i++) {
            const futureDate = new Date();
            futureDate.setDate(futureDate.getDate() + i);
            const dateFormatted = `${String(futureDate.getDate()).padStart(2, '0')}/${String(futureDate.getMonth() + 1).padStart(2, '0')}`;
            const dayName = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : dayNames[futureDate.getDay()];

            const high = 24 + Math.floor(Math.random() * 10);
            const low = high - 6 - Math.floor(Math.random() * 4);
            const rain = Math.floor(Math.random() * 40);

            const item = document.createElement('div');
            item.className = 'extended-item';
            item.innerHTML = `
                <div class="day">${dayName} (${dateFormatted})</div>
                <div class="forecast-icon"><i data-lucide="${icons[i % icons.length]}"></i></div>
                <div class="temps">
                    <span class="temp-high">${high}°</span>
                    <span class="temp-low">${low}°</span>
                </div>
                <div class="rain-prob">
                    <i data-lucide="droplets"></i>
                    <span>${rain}%</span>
                </div>
            `;
            container.appendChild(item);
        }

        this.renderIcons();
    }

    updateForecast() {
        const forecastGrid = document.getElementById('forecastGrid');
        forecastGrid.innerHTML = '';

        if (!this.forecastData.length) {
            this.createMockForecast(forecastGrid);
            return;
        }

        this.forecastData.forEach(day => {
            const forecastItem = document.createElement('div');
            forecastItem.className = 'forecast-item';
            forecastItem.innerHTML = `
                <div class="day">${day.day}</div>
                <div class="forecast-icon"><i data-lucide="${day.icon}"></i></div>
                <div class="temps">
                    <span class="temp-high">${day.high}°</span>
                    <span class="temp-low">${day.low}°</span>
                </div>
            `;
            forecastGrid.appendChild(forecastItem);
        });

        this.renderIcons();
    }

    createMockForecast(container) {
        const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
        const icons = ['sun', 'cloud-sun', 'cloud', 'cloud-drizzle', 'cloud-rain', 'cloud-lightning', 'sun'];

        for (let i = 0; i < 7; i++) {
            const futureDate = new Date();
            futureDate.setDate(futureDate.getDate() + i);
            const dateFormatted = `${String(futureDate.getDate()).padStart(2, '0')}/${String(futureDate.getMonth() + 1).padStart(2, '0')}`;
            const dayName = i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : dayNames[futureDate.getDay()];

            const high = 24 + Math.floor(Math.random() * 10);
            const low = high - 6 - Math.floor(Math.random() * 4);

            const forecastItem = document.createElement('div');
            forecastItem.className = 'forecast-item';
            forecastItem.innerHTML = `
                <div class="day">${dayName} (${dateFormatted})</div>
                <div class="forecast-icon"><i data-lucide="${icons[i]}"></i></div>
                <div class="temps">
                    <span class="temp-high">${high}°</span>
                    <span class="temp-low">${low}°</span>
                </div>
            `;
            container.appendChild(forecastItem);
        }

        this.renderIcons();
    }

    updateAlerts(current, hourly, daily) {
        const alertsContainer = document.getElementById('alertsContainer');
        alertsContainer.innerHTML = '';

        if (!current || !daily) return;

        const alerts = [];
        const currentHour = new Date().getHours();
        const isPeakSunTime = currentHour >= 10 && currentHour <= 16;
        const isDay = Number(current.is_day) === 1;

        const weatherCode = Number(current.weather_code);
        const humidity = Number(current.relative_humidity_2m);
        const windSpeed = Number(current.wind_speed_10m);
        const feelsLike = Number(current.apparent_temperature);
        const currentUv = hourly?.uv_index?.[currentHour] ?? daily.uv_index_max?.[0] ?? 0;

        const todayMax = daily.temperature_2m_max?.[0];
        const todayMin = daily.temperature_2m_min?.[0];
        const tomorrowMax = daily.temperature_2m_max?.[1];
        const todayRainProb = daily.precipitation_probability_max?.[0] || 0;
        const todayRainMm = daily.precipitation_sum?.[0] || 0;

        const isStormNow = [95, 96, 99].includes(weatherCode);
        const isHeavyRainNow = [65, 67, 82].includes(weatherCode);
        const isRainingNow = [51, 53, 55, 61, 63, 80, 81].includes(weatherCode);

        // 1. Tempestade de Chuva / Vento e Risco de Alagamentos
        if (this.userPreferences.rainAlerts) {
            if (isStormNow || isHeavyRainNow || todayRainMm >= 30) {
                alerts.push({
                    title: 'Alerta de Tempestade e Risco de Alagamentos',
                    description: isStormNow
                        ? 'Tempestade ativa na região com risco de ventos fortes e pontos de alagamento.'
                        : `Volume elevado de chuva previsto hoje (${Math.round(todayRainMm)} mm / ${todayRainProb}% de chance).`,
                    care: 'Cuidado com alagamentos: não atravesse ruas ou avenidas alagadas. Evite áreas abertas, não se abrigue sob árvores e proteja-se de tempestades de chuva e vento.',
                    type: 'high',
                    icon: 'cloud-lightning'
                });
            } else if (isRainingNow || todayRainProb >= 40) {
                alerts.push({
                    title: 'Tempo Chuvoso — Leve Guarda-Chuva',
                    description: `Probabilidade de chuva de ${todayRainProb}% hoje${todayRainMm > 0 ? ` (${todayRainMm.toFixed(1)} mm)` : ''}.`,
                    care: 'Carregue um guarda-chuva ou capa ao sair, redobre a atenção no trânsito e fique atento a possíveis acúmulos de água em vias baixas.',
                    type: 'warning',
                    icon: 'umbrella'
                });
            }
        }

        // 2. Tempestade de Vento / Ventos Fortes
        if (this.userPreferences.careAlerts && windSpeed >= 35) {
            alerts.push({
                title: windSpeed >= 50 ? 'Alerta de Tempestade de Vento' : 'Cuidado com Ventos Fortes',
                description: `Rajadas de vento atingindo ${Math.round(windSpeed)} km/h.`,
                care: 'Feche portas e janelas, recolha objetos soltos em varandas e evite estacionar ou caminhar perto de árvores, placas e postes.',
                type: windSpeed >= 50 ? 'high' : 'warning',
                icon: 'wind'
            });
        }

        // 3. Sol Forte, Protetor Solar, Guarda-Sol e Horário de Pico
        if (this.userPreferences.careAlerts && isDay && (currentUv >= 6 || (todayMax >= 32 && [0, 1, 2].includes(weatherCode)))) {
            const isExtremeSun = currentUv >= 8 || todayMax >= 35;
            alerts.push({
                title: isExtremeSun ? 'Sol Muito Forte — Evite Sair Agora' : 'Sol Forte e Radiação UV Alta',
                description: `Índice UV em ${Math.round(currentUv)}${isPeakSunTime ? ' no horário de pico solar (10h às 16h)' : ''}.`,
                care: 'Passe protetor solar (reaplique a cada 2h), evite sair entre 10h e 16h por conta do sol forte e, se precisar caminhar na rua, carregue um guarda-sol, boné e óculos escuros.',
                type: isExtremeSun ? 'high' : 'warning',
                icon: 'sun-medium'
            });
        }

        // 4. Calor e Ar Seco — Hidratação (Beba Água)
        if (this.userPreferences.heatAlerts || this.userPreferences.careAlerts) {
            if (feelsLike >= 32 || todayMax >= 33 || humidity <= 30) {
                const isCritical = feelsLike >= 36 || humidity <= 20;
                const motivo = humidity <= 30
                    ? `Ar seco (${Math.round(humidity)}% de umidade) e máxima de ${this.formatTemp(todayMax)}°.`
                    : `Calor intenso com sensação térmica de ${this.formatTemp(feelsLike)}°.`;

                alerts.push({
                    title: isCritical ? 'Alerta de Calor / Ar Seco — Hidrate-se' : 'Lembrete de Hidratação',
                    description: motivo,
                    care: 'Beba bastante água ao longo do dia para se hidratar (mesmo sem sede), prefira roupas leves e evite esforço físico intenso nos horários mais quentes.',
                    type: isCritical ? 'high' : 'warning',
                    icon: 'droplets'
                });
            }
        }

        // 5. Mudança Brusca de Temperatura (Hoje -> Amanhã)
        if (this.userPreferences.careAlerts && todayMax !== undefined && tomorrowMax !== undefined) {
            const diffTomorrow = tomorrowMax - todayMax;
            if (diffTomorrow <= -5) {
                alerts.push({
                    title: 'Queda Brusca de Temperatura Amanhã',
                    description: `A máxima deve cair cerca de ${Math.abs(Math.round(diffTomorrow))}°C amanhã.`,
                    care: 'Separe agasalhos com antecedência e evite choque térmico ao sair cedo ou à noite.',
                    type: 'info',
                    icon: 'trending-down'
                });
            } else if (diffTomorrow >= 5) {
                alerts.push({
                    title: 'Aumento Rápido de Temperatura Amanhã',
                    description: `A máxima deve subir cerca de ${Math.round(diffTomorrow)}°C amanhã.`,
                    care: 'Prepare roupas mais frescas, protetor solar e reforce o consumo de água.',
                    type: 'info',
                    icon: 'trending-up'
                });
            }
        }

        // 6. Grande Variação Térmica no Mesmo Dia / Frio
        if (this.userPreferences.careAlerts) {
            if (todayMax !== undefined && todayMin !== undefined && (todayMax - todayMin) >= 12) {
                alerts.push({
                    title: 'Grande Variação Térmica Hoje',
                    description: `Diferença de ${Math.round(todayMax - todayMin)}°C entre a mínima e a máxima.`,
                    care: 'Vista-se em camadas (camiseta + casaco leve) para se adaptar facilmente do início da manhã ao meio da tarde.',
                    type: 'info',
                    icon: 'thermometer'
                });
            }

            if (todayMin !== undefined && todayMin <= 12) {
                alerts.push({
                    title: 'Alerta de Frio',
                    description: `Mínima prevista de ${this.formatTemp(todayMin)}° hoje.`,
                    care: 'Agasalhe-se bem, proteja extremidades e mantenha-se aquecido à noite.',
                    type: 'info',
                    icon: 'thermometer-snowflake'
                });
            }
        }

        // Renderizar cards de alerta
        alerts.forEach(alert => {
            const alertElement = document.createElement('div');
            alertElement.className = `alert ${alert.type === 'high' ? '' : alert.type}`;
            alertElement.innerHTML = `
                <i data-lucide="${alert.icon}"></i>
                <div class="alert-content">
                    <div class="alert-header">
                        <div class="alert-title">${alert.title}</div>
                    </div>
                    <div class="alert-description">${alert.description}</div>
                    <div class="alert-care"><strong>Cuidados:</strong> ${alert.care}</div>
                </div>
            `;
            alertsContainer.appendChild(alertElement);
        });

        this.renderIcons();

        // Notificação automática do navegador para o alerta mais crítico
        const criticalAlert = alerts.find(a => a.type === 'high') || alerts[0];
        if (criticalAlert) {
            this.notifyCriticalAlert(criticalAlert);
        }
    }

    notifyCriticalAlert(alert) {
        if (!this.userPreferences.browserNotifications || !('Notification' in window) || Notification.permission !== 'granted') {
            return;
        }

        const alertSignature = `${this.currentLocation.city}_${alert.title}_${new Date().toDateString()}`;
        if (localStorage.getItem('lastNotifiedAlert') === alertSignature) return;

        new Notification(`${alert.title} — ${this.currentLocation.city}`, {
            body: `${alert.description} ${alert.care}`,
            icon: 'icons/icon-128x128.png'
        });

        localStorage.setItem('lastNotifiedAlert', alertSignature);
    }

    getWeatherIconName(weatherCode, isDay = 1) {
        const code = Number(weatherCode);
        const day = Number(isDay) === 1;

        if (code === 0) return day ? 'sun' : 'moon';
        if (code === 1 || code === 2) return day ? 'cloud-sun' : 'cloud-moon';
        if (code === 3) return 'cloud';
        if (code === 45 || code === 48) return 'cloud-fog';
        if ([51, 53, 55, 56, 57].includes(code)) return 'cloud-drizzle';
        if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'cloud-rain';
        if ([71, 73, 75, 77, 85, 86].includes(code)) return 'cloud-snow';
        if ([95, 96, 99].includes(code)) return 'cloud-lightning';
        return day ? 'sun' : 'moon';
    }

    getConditionText(weatherCode) {
        const conditions = {
            '0': 'Céu limpo', '1': 'Poucas nuvens', '2': 'Parcialmente nublado', '3': 'Nublado',
            '45': 'Neblina', '48': 'Neblina com geada', '51': 'Chuvisco leve', '53': 'Chuvisco moderado',
            '55': 'Chuvisco intenso', '56': 'Chuvisco congelante leve', '57': 'Chuvisco congelante intenso',
            '61': 'Chuva leve', '63': 'Chuva moderada', '65': 'Chuva forte', '66': 'Chuva congelante leve',
            '67': 'Chuva congelante forte', '71': 'Queda de neve leve', '73': 'Queda de neve moderada',
            '75': 'Queda de neve forte', '77': 'Grãos de neve', '80': 'Pancadas de chuva leves',
            '81': 'Pancadas de chuva moderadas', '82': 'Pancadas de chuva violentas', '85': 'Pancadas de neve leves',
            '86': 'Pancadas de neve fortes', '95': 'Tempestade', '96': 'Tempestade com granizo leve',
            '99': 'Tempestade com granizo forte'
        };
        return conditions[weatherCode.toString()] || 'Condição desconhecida';
    }

    getCachedData(key) {
        const cached = localStorage.getItem(`weather_v3_${key}`);
        if (!cached) return null;

        const { data, timestamp } = JSON.parse(cached);
        const isExpired = Date.now() - timestamp > 15 * 60 * 1000;
        return isExpired ? null : data;
    }

    setCachedData(key, data) {
        localStorage.setItem(`weather_v3_${key}`, JSON.stringify({
            data,
            timestamp: Date.now()
        }));
    }

    loadPreferences() {
        const saved = localStorage.getItem('weatherPreferences');
        const defaults = {
            theme: 'dark',
            unit: 'celsius',
            rainAlerts: true,
            heatAlerts: true,
            careAlerts: true,
            browserNotifications: false
        };
        return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    }

    savePreferences() {
        localStorage.setItem('weatherPreferences', JSON.stringify(this.userPreferences));
    }

    applyTheme() {
        document.body.setAttribute('data-theme', this.userPreferences.theme);
        document.getElementById('themeToggle').checked = this.userPreferences.theme === 'light';
    }

    toggleTheme(e) {
        this.userPreferences.theme = e.target.checked ? 'light' : 'dark';
        this.applyTheme();
        this.savePreferences();
    }

    toggleUnit(e) {
        this.userPreferences.unit = e.target.checked ? 'fahrenheit' : 'celsius';
        this.savePreferences();
        if (this.currentWeatherData) {
            this.updateWeatherDisplay();
        }
    }

    updateWeatherDisplay() {
        if (this.currentWeatherData) {
            this.updateCurrentWeather(
                this.currentWeatherData.current,
                this.currentWeatherData.hourly,
                this.currentWeatherData.daily
            );
            this.processDailyData(this.currentWeatherData.daily);
            this.processExtendedForecast(this.currentWeatherData.daily);
            this.updateChart(document.querySelector('.tab.active').dataset.tab);
            this.updateAlerts(
                this.currentWeatherData.current,
                this.currentWeatherData.hourly,
                this.currentWeatherData.daily
            );
            this.renderIcons();
        }
    }

    updateAlertPreference(type, enabled) {
        this.userPreferences[`${type}Alerts`] = enabled;
        this.savePreferences();
        if (this.currentWeatherData) {
            this.updateAlerts(
                this.currentWeatherData.current,
                this.currentWeatherData.hourly,
                this.currentWeatherData.daily
            );
        }
    }

    loadSearchHistory() {
        const history = localStorage.getItem('searchHistory');
        return history ? JSON.parse(history) : [];
    }

    saveSearchHistory() {
        localStorage.setItem('searchHistory', JSON.stringify(this.searchHistory));
    }

    addToSearchHistory(city) {
        if (!this.searchHistory.includes(city)) {
            this.searchHistory.unshift(city);
            this.searchHistory = this.searchHistory.slice(0, 10);
            this.saveSearchHistory();
            this.updateSearchHistory();
        }
    }

    updateSearchHistory() {
        const container = document.getElementById('historyList');
        container.innerHTML = this.searchHistory.map(city =>
            `<div class="history-item" onclick="weatherApp.performSearch('${city}')">${city}</div>`
        ).join('');
    }

    checkOnlineStatus() {
        this.isOnline = navigator.onLine;
        this.handleOnlineStatus(this.isOnline);
    }

    handleOnlineStatus(online) {
        this.isOnline = online;
        const indicator = document.getElementById('offlineIndicator');

        if (online) {
            indicator.style.display = 'none';
            this.forceRefresh = true;
            this.loadWeatherData();
        } else {
            indicator.style.display = 'flex';
            this.showError('Sem conexão. Dados podem estar desatualizados.', 'warning');
        }
    }

    setupPeriodicUpdates() {
        setInterval(() => {
            if (this.isOnline) {
                this.forceRefresh = true;
                this.loadWeatherData();
            }
        }, 30 * 60 * 1000);
    }

    showLoading(message = 'Carregando dados meteorológicos...') {
        document.getElementById('loadingMessage').textContent = message;
        document.getElementById('loading').style.display = 'flex';
        document.getElementById('weatherContent').style.opacity = '0.5';
    }

    hideLoading() {
        document.getElementById('loading').style.display = 'none';
        document.getElementById('weatherContent').style.opacity = '1';
    }

    toggleSettings() {
        const panel = document.getElementById('settingsPanel');
        panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    }

    updateTime() {
        const now = new Date();
        const timeString = now.toLocaleString('pt-BR', {
            weekday: 'long',
            hour: '2-digit',
            minute: '2-digit'
        });
        document.getElementById('currentTime').textContent = timeString;
    }

    showError(message, type = 'error') {
        const errorDiv = document.getElementById('error');
        errorDiv.innerHTML = `<i data-lucide="alert-triangle"></i><span>${message}</span>`;
        errorDiv.style.display = 'flex';
        errorDiv.className = type === 'warning' ? 'error warning' : 'error';
        this.renderIcons();

        setTimeout(() => {
            errorDiv.style.display = 'none';
        }, 5000);
    }
}

const weatherApp = new WeatherApp();
