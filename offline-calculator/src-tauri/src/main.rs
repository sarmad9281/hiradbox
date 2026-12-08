// جلوگیری از باز شدن کنسول اضافی در ویندوز
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    hiradbox_offline_calculator_lib::run()
}
