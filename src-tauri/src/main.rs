#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    velune_desktop_lib::wait_for_updater_parent_exit();
    velune_desktop_lib::run();
}
