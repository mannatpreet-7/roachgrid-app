
import {
  getSavedPlaces,
  savePlace,
  removeSavedPlace,
  getCulturalFavorites,
  saveCulturalFavorite,
  removeCulturalFavorite,
  getUpdates,
} from "../api/services";

import { createContext, useContext, useEffect, useState } from "react";

import {
  read,
  write,
  initialData,
  initialLocation,
} from "../utils/storage";

const Context = createContext(null);

export function AppProvider({ children }) {
  const [data, setData] = useState(initialData);

  const [theme, setTheme] = useState(() =>
    read(
      "pref:theme",
      matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light",
    ),
  );

  const [location, setLocationState] = useState(initialLocation);
  const [notice, setNotice] = useState("");

  // ==========================================
  // THEME
  // ==========================================

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // ==========================================
  // NOTIFICATIONS
  // ==========================================

  useEffect(() => {
    if (!notice) return;

    const t = setTimeout(() => setNotice(""), 6000);

    return () => clearTimeout(t);
  }, [notice]);

  // ==========================================
  // LOAD SAVED PLACES FROM MYSQL
  // ==========================================

  useEffect(() => {
    let active = true;

    getSavedPlaces()
      .then((saved) => {
        if (active) {
          setData((current) => ({
            ...current,
            saved,
          }));
        }
      })
      .catch((error) => {
        if (active) {
          setNotice(
            "Could not load saved places: " + error.message,
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // ==========================================
  // LOAD CULTURAL FAVORITES FROM MYSQL
  // ==========================================

  useEffect(() => {
    let active = true;

    getCulturalFavorites()
      .then((favorites) => {
        if (active) {
          setData((current) => ({
            ...current,
            favorites,
          }));
        }
      })
      .catch((error) => {
        if (active) {
          setNotice(
            "Could not load cultural favorites: " + error.message,
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // ==========================================
  // LOAD COMMUNITY UPDATES FROM MYSQL
  // ==========================================

  useEffect(() => {
    let active = true;

    getUpdates()
      .then((updates) => {
        if (active) {
          setData((current) => ({
            ...current,
            updates,
          }));
        }
      })
      .catch((error) => {
        if (active) {
          setNotice(
            "Could not load community updates: " + error.message,
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // ==========================================
  // UPDATE APPLICATION DATA
  // ==========================================

  function update(fn) {
    try {
      const next = fn(data);

      write("app-v1", next);
      setData(next);

      return true;
    } catch (e) {
      setNotice(e.message);
      return false;
    }
  }

  // ==========================================
  // THEME TOGGLE
  // ==========================================

  function toggleTheme() {
    try {
      const next = theme === "dark" ? "light" : "dark";

      write("pref:theme", next);
      setTheme(next);
    } catch (e) {
      setNotice(e.message);
    }
  }

  // ==========================================
  // LOCATION
  // ==========================================

  function setLocation(p) {
    setLocationState(p);

    try {
      write("pref:last-position", p);
    } catch (e) {
      setNotice(e.message);
    }
  }

  // ==========================================
  // SAVED PLACES - MYSQL
  // ==========================================

  async function toggleSaved(place) {
    const existing = data.saved.find(
      (p) => p.id === place.id,
    );

    try {
      if (existing) {
        if (!existing.placeId) {
          throw new Error(
            "Saved place ID is missing. Please refresh.",
          );
        }

        await removeSavedPlace(existing.placeId);

        update((d) => ({
          ...d,
          saved: d.saved.filter(
            (p) => p.id !== place.id,
          ),
        }));

        setNotice("Place removed from saved places.");
      } else {
        const savedPlace = await savePlace(place);

        update((d) => ({
          ...d,
          saved: [...d.saved, savedPlace],
        }));

        setNotice("Place saved successfully!");
      }
    } catch (error) {
      setNotice(
        error.message || "Could not update saved places.",
      );
    }
  }

  // ==========================================
  // CULTURAL FAVORITES - MYSQL
  // ==========================================

  async function toggleFavorite(id) {
    const existing = data.favorites.includes(id);

    try {
      if (existing) {
        await removeCulturalFavorite(id);

        update((d) => ({
          ...d,
          favorites: d.favorites.filter(
            (item) => item !== id,
          ),
        }));

        setNotice("Favorite removed.");
      } else {
        await saveCulturalFavorite(id);

        update((d) => ({
          ...d,
          favorites: [...d.favorites, id],
        }));

        setNotice("Favorite saved successfully!");
      }
    } catch (error) {
      setNotice(
        error.message || "Could not update cultural favorites.",
      );
    }
  }

  // ==========================================
  // CONTEXT PROVIDER
  // ==========================================

  return (
    <Context.Provider
      value={{
        data,
        update,
        theme,
        toggleTheme,
        location,
        setLocation,
        toggleSaved,
        toggleFavorite,
        notify: setNotice,
      }}
    >
      {children}

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </Context.Provider>
  );
}

export const useApp = () => useContext(Context);
